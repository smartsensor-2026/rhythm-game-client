import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspaceRoot = resolve(clientRoot, '..');
const gameRoot = join(workspaceRoot, 'rhythm-game');
const bridgeRoot = join(workspaceRoot, 'rtc-bridge-go');
const signalingPort = 4174;
const clientPort = 4173;
const signalingUrl = `http://127.0.0.1:${signalingPort}/api/signal`;
const pythonExecutable = process.env.PYTHON ?? 'python';
const botScenario = process.argv.includes('--bot');
const movementScenario = process.argv.includes('--movement');
const multiPeerScenario = process.argv.includes('--multi');
const seedArgument = process.argv.find((argument) => argument.startsWith('--seed='));
const gameSeed = seedArgument ? Number(seedArgument.slice('--seed='.length)) : 1;
const children = [];

function startProcess(command, args, options) {
  const child = spawn(command, args, {
    windowsHide: true,
    ...options,
  });
  children.push(child);
  child.stderr?.on('data', (data) => process.stderr.write(data));
  child.on('error', (error) => {
    console.error(`[e2e] failed to start ${command}:`, error);
  });
  return child;
}

function runCommand(command, args, cwd) {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', (data) => {
      output += data;
    });
    child.stderr.on('data', (data) => {
      output += data;
    });
    child.on('error', rejectCommand);
    child.on('close', (code) => {
      if (code === 0) {
        resolveCommand(output);
      } else {
        rejectCommand(
          new Error(`${command} exited with code ${code}:\n${output}`)
        );
      }
    });
  });
}

class JsonEventSource {
  constructor(stream, label) {
    this.events = [];
    this.waiters = new Map();
    this.handlers = new Map();
    this.label = label;
    this.lines = createInterface({ input: stream });
    this.lines.on('line', (line) => this.handleLine(line));
  }

  on(eventName, handler) {
    const handlers = this.handlers.get(eventName) ?? [];
    handlers.push(handler);
    this.handlers.set(eventName, handlers);
  }

  handleLine(line) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      console.error(`[e2e] ${this.label} emitted invalid JSON: ${line}`);
      return;
    }

    if (event.event === 'error') {
      this.rejectWaiters(new Error(`${this.label}: ${event.error}`));
      return;
    }

    const handlers = this.handlers.get(event.event);
    handlers?.forEach((handler) => handler(event));

    const waiters = this.waiters.get(event.event);
    if (waiters?.length) {
      waiters.shift().resolve(event);
      return;
    }
    if (!handlers?.length) this.events.push(event);
  }

  rejectWaiters(error) {
    for (const waiters of this.waiters.values()) {
      for (const waiter of waiters) waiter.reject(error);
    }
    this.waiters.clear();
  }

  waitFor(eventName, timeoutMs = 90_000) {
    const index = this.events.findIndex((event) => event.event === eventName);
    if (index >= 0) return Promise.resolve(this.events.splice(index, 1)[0]);

    return new Promise((resolveEvent, rejectEvent) => {
      const waiter = {
        resolve: (event) => {
          clearTimeout(timer);
          resolveEvent(event);
        },
        reject: (error) => {
          clearTimeout(timer);
          rejectEvent(error);
        },
      };
      const timer = setTimeout(() => {
        const waiters = this.waiters.get(eventName) ?? [];
        this.waiters.set(
          eventName,
          waiters.filter((item) => item !== waiter)
        );
        rejectEvent(
          new Error(`Timed out waiting for ${this.label} event "${eventName}".`)
        );
      }, timeoutMs);
      const waiters = this.waiters.get(eventName) ?? [];
      waiters.push(waiter);
      this.waiters.set(eventName, waiters);
    });
  }
}

async function waitForHttp(url, child, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early with code ${child.exitCode}.`);
    }
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error(`Server did not become ready at ${url}: ${lastError}`);
}

async function waitForPeerCount(peerIds, expectedCount, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (peerIds.size < expectedCount && Date.now() < deadline) {
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
  }
  if (peerIds.size < expectedCount) {
    throw new Error(`Timed out waiting for ${expectedCount} connected WebRTC peers.`);
  }
}

async function stopProcess(child, closeInput = false) {
  if (!child || child.exitCode !== null) return;
  if (closeInput && child.stdin && !child.stdin.destroyed) {
    child.stdin.end();
  } else {
    child.kill();
  }

  await Promise.race([
    once(child, 'close'),
    new Promise((resolveDelay) => setTimeout(resolveDelay, 3000)),
  ]);
  if (child.exitCode === null) child.kill();
}

function sendSensorInput(mockDevice, input) {
  if (!mockDevice.stdin || mockDevice.stdin.destroyed) {
    throw new Error('Mock Arduino stdin closed before receiving sensor input.');
  }
  mockDevice.stdin.write(
    `${JSON.stringify({ type: 'sensor_input', ...input })}\n`
  );
}

function sendBridgeMessage(bridge, data, channel = 'reliable', peerId) {
  if (!bridge?.stdin || bridge.stdin.destroyed) {
    throw new Error('Go bridge stdin closed before a relayed message was sent.');
  }
  const command = { cmd: 'send', channel, data };
  if (peerId) command.peer_id = peerId;
  bridge.stdin.write(`${JSON.stringify(command)}\n`);
}

async function sendAnalogSamples(
  mockDevice,
  { x = 512, y = 512, power = 1023 },
  count = 1
) {
  for (let index = 0; index < count; index++) {
    sendSensorInput(mockDevice, { sensor: 'analog', x, y, power });
    if (index < count - 1) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 105));
    }
  }
}

function withTimeout(promise, timeoutMs, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function main() {
  if (!Number.isInteger(gameSeed)) {
    throw new Error(`Invalid E2E seed: ${gameSeed}.`);
  }

  const tempBuildDir = await mkdtemp(join(tmpdir(), 'rhythm-game-e2e-'));
  const bridgeExecutable = join(
    tempBuildDir,
    process.platform === 'win32' ? 'rtc-bridge.exe' : 'rtc-bridge'
  );
  let browser;
  let goBridge;
  let p2Bridge;
  let p2LocalBridge;
  let secondPage;

  try {
    console.log('[e2e] Building the real Go WebRTC bridge...');
    await runCommand('go', ['build', '-o', bridgeExecutable, '.'], bridgeRoot);

    const signaling = startProcess(
      process.execPath,
      [join(clientRoot, 'scripts', 'local-signaling-server.mjs')],
      {
        cwd: clientRoot,
        env: {
          ...process.env,
          E2E_SIGNALING_PORT: String(signalingPort),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    await waitForHttp(
      `http://127.0.0.1:${signalingPort}/api/health`,
      signaling
    );

    const vite = startProcess(
      process.execPath,
      [join(clientRoot, 'node_modules', 'vite', 'bin', 'vite.js'),
        '--host', '127.0.0.1', '--port', String(clientPort), '--strictPort',
        '--bypass-lock'],
      {
        cwd: clientRoot,
        env: {
          ...process.env,
          VITE_SIGNALING_URL: signalingUrl,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    await waitForHttp(`http://127.0.0.1:${clientPort}`, vite);

    goBridge = startProcess(
      bridgeExecutable,
      [
        '--url', signalingUrl,
        '--mdns', 'disabled',
        '--port-min', '0',
        '--port-max', '0',
        '--tcp-port', '0',
        '--reconnect=false',
      ],
      { cwd: bridgeRoot, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    const bridgeEvents = new JsonEventSource(goBridge.stdout, 'Go bridge');
    const connectedPeerIds = new Set();
    const connectedPeerKinds = new Map();
    bridgeEvents.on('connected', (event) => {
      if (event.peer_id) {
        connectedPeerIds.add(event.peer_id);
        connectedPeerKinds.set(
          event.peer_id,
          connectedPeerIds.size === 1 ? 'browser' : 'arduino'
        );
      }
    });
    bridgeEvents.on('disconnected', (event) => {
      connectedPeerIds.delete(event.peer_id);
      connectedPeerKinds.delete(event.peer_id);
    });
    const readyEvent = await bridgeEvents.waitFor('ready');

    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') {
        console.error('[browser]', message.text());
      }
    });
    page.on('pageerror', (error) => {
      console.error('[browser] uncaught error:', error);
    });
    await page.goto(`http://127.0.0.1:${clientPort}`);
    await page.getByLabel('Arduino 컨트롤러 2글자 연결 코드').fill(readyEvent.room);
    await page.getByRole('button', { name: 'P2P 연결' }).click();
    await page.getByText('CONNECTED', { exact: true }).waitFor({
      timeout: 60_000,
    });
    await waitForPeerCount(connectedPeerIds, 1);

    try {
      await page.getByTestId('lobby-room-selection').waitFor({ timeout: 10_000 });
    } catch (error) {
      console.error('[e2e] client view after controller connection:', await page.locator('body').innerText());
      throw error;
    }
    await page.getByRole('button', { name: '방 만들기' }).click();
    await page.getByTestId('lobby-screen').waitFor();
    await page.getByTestId('peer-list-pending').waitFor();
    if (await page.getByText('연결된 기기 (0)', { exact: true }).count()) {
      throw new Error('The lobby showed zero connected devices before receiving host state.');
    }
    const gameRoomBadge = await page.getByTestId('game-room-badge').innerText();
    const gameRoomCode = gameRoomBadge.match(/방 ([A-Z0-9]{4})/)?.[1];
    if (!gameRoomCode) throw new Error(`Could not read game room code: ${gameRoomBadge}`);

    if (multiPeerScenario) {
      p2LocalBridge = startProcess(
        bridgeExecutable,
        [
          '--url', signalingUrl,
          '--mdns', 'disabled',
          '--port-min', '0',
          '--port-max', '0',
          '--tcp-port', '0',
          '--reconnect=false',
        ],
        { cwd: bridgeRoot, stdio: ['pipe', 'pipe', 'pipe'] }
      );
      const p2LocalEvents = new JsonEventSource(p2LocalBridge.stdout, 'P2 local Arduino bridge');
      const p2LocalPeerIds = new Set();
      p2LocalEvents.on('connected', (event) => {
        if (event.peer_id) p2LocalPeerIds.add(event.peer_id);
      });
      p2LocalEvents.on('disconnected', (event) => {
        p2LocalPeerIds.delete(event.peer_id);
      });
      const p2LocalReady = await p2LocalEvents.waitFor('ready');
      if (p2LocalReady.room === readyEvent.room) {
        throw new Error('P1 and P2 local Arduino bridges unexpectedly share a device code.');
      }

      let upstreamEvents;
      p2LocalEvents.on('message', (event) => {
        let packet;
        try {
          packet = JSON.parse(event.data);
        } catch {
          return;
        }

        if (packet.type === 'game_room_join') {
          sendBridgeMessage(
            p2LocalBridge,
            JSON.stringify({ type: 'game_room_status', status: 'connecting' }),
            'reliable',
            event.peer_id
          );
          if (p2Bridge) return;

          p2Bridge = startProcess(
            bridgeExecutable,
            [
              '--url', signalingUrl,
              '--room', packet.host_device_room_id,
              '--mdns', 'disabled',
              '--port-min', '0',
              '--port-max', '0',
              '--tcp-port', '0',
              '--reconnect=false',
            ],
            { cwd: bridgeRoot, stdio: ['pipe', 'pipe', 'pipe'] }
          );
          upstreamEvents = new JsonEventSource(p2Bridge.stdout, 'P2 upstream Arduino bridge');
          upstreamEvents.on('connected', (connectedEvent) => {
            sendBridgeMessage(
              p2Bridge,
              JSON.stringify({
                type: 'lobby_join',
                kind: 'arduino',
                preferred_role: 'P2',
              }),
              'reliable',
              connectedEvent.peer_id
            );
            for (const localPeerId of p2LocalPeerIds) {
              sendBridgeMessage(
                p2LocalBridge,
                JSON.stringify({ type: 'game_room_status', status: 'connected' }),
                'reliable',
                localPeerId
              );
            }
          });
          upstreamEvents.on('message', (upstreamMessage) => {
            for (const localPeerId of p2LocalPeerIds) {
              sendBridgeMessage(
                p2LocalBridge,
                upstreamMessage.data,
                upstreamMessage.channel,
                localPeerId
              );
            }
          });
          return;
        }

        if (
          ['game_command', 'game_settings', 'lobby_settings', 'lobby_start'].includes(packet.type) &&
          p2Bridge
        ) {
          sendBridgeMessage(p2Bridge, event.data, event.channel);
        }
      });

      secondPage = await browser.newPage();
      await secondPage.goto(`http://127.0.0.1:${clientPort}`);
      await secondPage.getByLabel('Arduino 컨트롤러 2글자 연결 코드').fill(p2LocalReady.room);
      await secondPage.getByRole('button', { name: 'P2P 연결' }).click();
      await secondPage.getByText('CONNECTED', { exact: true }).waitFor({
        timeout: 60_000,
      });
      await waitForPeerCount(p2LocalPeerIds, 1);
      await waitForPeerCount(connectedPeerIds, 1);
      await secondPage.getByTestId('lobby-room-selection').waitFor();
      await secondPage.getByTestId('game-room-code-input').fill(gameRoomCode);
      await secondPage.getByRole('button', { name: '방 들어가기' }).click();
      await secondPage.getByTestId('lobby-screen').waitFor();
      await secondPage.getByTestId('game-room-badge').filter({ hasText: gameRoomCode }).waitFor();
      await secondPage.getByTestId('game-room-connection-status')
        .filter({ hasText: 'P1 Arduino에 연결됐어요.' })
        .waitFor({ timeout: 60_000 });
      if (!upstreamEvents) throw new Error('P2 Arduino did not start its upstream bridge.');
      await waitForPeerCount(connectedPeerIds, 2);
    }

    const mockDevice = startProcess(
      pythonExecutable,
      [
        join(gameRoot, 'python', 'mock_device.py'),
        '--server',
        '--wait-for-start',
        '--omit-start-lobby-state',
        '--seed', String(gameSeed),
      ],
      {
        cwd: join(gameRoot, 'python'),
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );
    const mockExit = once(mockDevice, 'close');
    let finishMatch;
    let failMatch;
    let acknowledgeSettings;
    const gameSettingsReady = new Promise((resolveSettings) => {
      acknowledgeSettings = resolveSettings;
    });
    const matchFinished = new Promise((resolveMatch, rejectMatch) => {
      finishMatch = resolveMatch;
      failMatch = rejectMatch;
    });
    let botShotEvent = null;
    let p1HpAfterBotShot = null;

    bridgeEvents.on('message', (event) => {
      if (event.channel !== 'reliable') return;
      if (!mockDevice.stdin || mockDevice.stdin.destroyed) {
        failMatch(new Error('Mock Arduino stdin closed before receiving a command.'));
        return;
      }
      let packet;
      try {
        packet = JSON.parse(event.data);
      } catch {
        return;
      }
      if (packet.type === 'lobby_join') return;
      if (packet.type === 'sensor_input') {
        packet = {
          type: 'sensor_input',
          sensor: packet.event,
          x: packet.x,
          y: packet.y,
          power: packet.power,
        };
      }
      mockDevice.stdin.write(`${JSON.stringify(packet)}\n`);
    });
    const mockLines = createInterface({ input: mockDevice.stdout });
    let p1Move = null;
    let p1Jump = null;
    let resolveP1AirMove;
    const p1AirMove = new Promise((resolve) => {
      resolveP1AirMove = resolve;
    });
    const mockOutputTask = (async () => {
      for await (const line of mockLines) {
        const packet = JSON.parse(line);
        if (packet.type === 'game_settings_ack') {
          acknowledgeSettings(packet);
        }
        if (packet.type === 'game_state' && packet.event?.actor === 'P1') {
          if (packet.event.type === 'moved') p1Move = packet;
          if (packet.event.type === 'jumped') p1Jump = packet;
          if (
            packet.event.type === 'moved' &&
            packet.state.players.P1.airborne
          ) {
            resolveP1AirMove(packet);
          }
        }
        if (
          packet.type === 'game_state' &&
          packet.event?.type === 'shot_resolved' &&
          packet.event.actor === 'P2'
        ) {
          botShotEvent = packet.event;
          p1HpAfterBotShot = packet.state.players.P1.hp;
        }
        let outboundData = line;
        if (packet.type === 'lobby_state' && packet.phase === 'lobby') {
          packet.peers = [...connectedPeerIds].map((peerId) => {
            const kind = connectedPeerKinds.get(peerId) ?? 'browser';
            return {
              peer_id: peerId,
              kind,
              role: kind === 'arduino' ? 'P2' : 'spectator',
            };
          });
          outboundData = JSON.stringify(packet);
        }
        if (!goBridge.stdin || goBridge.stdin.destroyed) {
          throw new Error('Go bridge stdin closed before mock state was sent.');
        }
        for (const peerId of connectedPeerIds) {
          goBridge.stdin.write(
            `${JSON.stringify({
              cmd: 'send',
              peer_id: peerId,
              channel: 'reliable',
              data: outboundData,
            })}\n`
          );
        }
        if (
          packet.type === 'game_state' &&
          packet.state.status === 'game_over'
        ) {
          finishMatch(packet.state);
          break;
        }
      }
    })().catch(failMatch);

    await page.getByTestId('peer-list').waitFor({ timeout: 10_000 });
    if (await page.getByText('연결된 기기 (0)', { exact: true }).count()) {
      throw new Error('The active lobby state showed zero connected devices.');
    }

    if (botScenario) {
      await page.getByLabel('봇 대전').check();
      // 첫 발에 정확히 맞히는지 확인하므로 실수가 없는 '어려움' 봇을 쓴다
      await page.getByLabel('어려움').check();
    } else if (multiPeerScenario) {
      await page.getByLabel('멀티 아두이노 (2대)').check();
    }
    await page.getByRole('button', { name: '게임 시작' }).click();
    await page.getByTestId('game-canvas').waitFor({ timeout: 10_000 });
    if (secondPage) {
      await secondPage.getByTestId('game-canvas').waitFor({ timeout: 10_000 });
    }
    await withTimeout(
      gameSettingsReady,
      10_000,
      'Game mode was not configured on the mock Arduino.'
    );
    if (movementScenario) {
      sendSensorInput(mockDevice, {
        sensor: 'analog',
        x: 900,
        y: 512,
        power: 1023,
      });
      await page.getByTestId('last-shot').filter({ hasText: 'P1 행동: moved' }).waitFor();
      const movementStatus = page
        .getByTestId('player-P1')
        .getByTestId('movement-status');
      await movementStatus.filter({ hasText: '이동 72px · 점프 가능' }).waitFor();
      if (
        p1Move?.state.players.P1.x !== 88 ||
        p1Move.event.distance !== 8 ||
        p1Move.state.players.P1.move_remaining !== 72
      ) {
        throw new Error(
          `Unexpected movement state: ${JSON.stringify(p1Move)}.`
        );
      }

      sendSensorInput(mockDevice, { sensor: 'jump' });
      await page.getByTestId('last-shot').filter({ hasText: 'P1 행동: jumped' }).waitFor();
      await page.waitForFunction(() => {
        const canvas = document.querySelector('[data-testid="game-canvas"]');
        if (!(canvas instanceof HTMLCanvasElement)) return false;
        const pixel = canvas.getContext('2d')?.getImageData(88, 310, 1, 1).data;
        return pixel?.[0] === 56 && pixel[1] === 189 && pixel[2] === 248;
      }, null, { timeout: 1_000 });
      if (
        !p1Jump ||
        p1Jump.event.distance !== 0 ||
        p1Jump.state.players.P1.x !== 88 ||
        p1Jump.state.players.P1.move_remaining !== 72 ||
        !p1Jump.state.players.P1.airborne ||
        p1Jump.state.players.P1.jump_available
      ) {
        throw new Error(
          `Unexpected jump state: ${JSON.stringify(p1Jump)}.`
        );
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 150));
      sendSensorInput(mockDevice, {
        sensor: 'analog',
        x: 900,
        y: 512,
        power: 1023,
      });
      const airborneMove = await withTimeout(
        p1AirMove,
        2_000,
        'P1 did not move while airborne.'
      );
      if (
        airborneMove.event.distance <= 0 ||
        airborneMove.state.players.P1.x <= 88 ||
        !airborneMove.state.players.P1.airborne ||
        airborneMove.state.players.P1.move_remaining >= 72
      ) {
        throw new Error(
          `Unexpected airborne movement: ${JSON.stringify(airborneMove)}.`
        );
      }
      await page.waitForFunction(({ x, y }) => {
        const canvas = document.querySelector('[data-testid="game-canvas"]');
        if (!(canvas instanceof HTMLCanvasElement)) return false;
        const pixel = canvas.getContext('2d')
          ?.getImageData(Math.round(x - 5), Math.round(y + 5), 1, 1).data;
        return pixel?.[0] === 56 && pixel[1] === 189 && pixel[2] === 248;
      }, {
        x: airborneMove.state.players.P1.x,
        y:
          airborneMove.state.terrain[airborneMove.state.players.P1.x] - 16,
      }, { timeout: 1_500 });

      mockDevice.stdin.end();
      await mockOutputTask;
      const [mockExitCode] = await mockExit;
      if (mockExitCode !== 0) {
        throw new Error(`Mock Arduino exited with code ${mockExitCode}.`);
      }

      console.log('[e2e] PASS: movement and jump reached the engine over WebRTC.');
      return;
    }

    if (multiPeerScenario) {
      sendSensorInput(mockDevice, { sensor: 'fire' });
      await page.getByTestId('match-status').filter({ hasText: 'P2 차례' }).waitFor();
      await secondPage.getByTestId('match-status').filter({ hasText: 'P2 차례' }).waitFor();

      p2Bridge.stdin.write(`${JSON.stringify({
        cmd: 'send',
        channel: 'reliable',
        data: JSON.stringify({ type: 'sensor_input', event: 'fire' }),
      })}\n`);
      await page.getByTestId('match-status').filter({ hasText: 'P1 차례' }).waitFor();
      await secondPage.getByTestId('match-status').filter({ hasText: 'P1 차례' }).waitFor();

      mockDevice.stdin.end();
      await mockOutputTask;
      const [mockExitCode] = await mockExit;
      if (mockExitCode !== 0) {
        throw new Error(`Mock Arduino exited with code ${mockExitCode}.`);
      }

      console.log('[e2e] PASS: P2 browser used its local Arduino bridge to join the P1 game room.');
      return;
    }

    if (botScenario) {
      await page.getByTestId('player-P2').getByText('P2 (봇)').waitFor();
      sendSensorInput(mockDevice, { sensor: 'fire' });
      await page.getByTestId('match-status').filter({ hasText: 'P1 차례' }).waitFor({
        timeout: 20_000,
      });
      await page.getByTestId('last-shot').filter({ hasText: 'P2 발사' }).waitFor();
      const p1Health = await page.getByTestId('player-P1').innerText();
      if (
        botShotEvent?.impact_type !== 'P1' ||
        botShotEvent.damage.P1 !== 40 ||
        // 지도에 따라 P1이 첫 발에 자기 포탄 피해를 입을 수 있으므로 보드가 알려 준 체력과 비교
        !new RegExp(`\\b${p1HpAfterBotShot}\\s+HP\\b`).test(p1Health)
      ) {
        throw new Error(
          `Bot did not land its expected opening hit: ${JSON.stringify(botShotEvent)}; P1="${p1Health}".`
        );
      }

      mockDevice.stdin.end();
      await mockOutputTask;
      const [mockExitCode] = await mockExit;
      if (mockExitCode !== 0) {
        throw new Error(`Mock Arduino exited with code ${mockExitCode}.`);
      }

      console.log('[e2e] PASS: P2 bot acted over the real WebRTC channel.');
      return;
    }

    sendSensorInput(mockDevice, { sensor: 'fire' });
    await page.getByTestId('match-status').filter({ hasText: 'P2 차례' }).waitFor();
    await sendAnalogSamples(mockDevice, { y: 0, power: 0 }, 33);
    sendSensorInput(mockDevice, { sensor: 'fire' });
    await page.getByTestId('match-status').filter({ hasText: 'P1 차례' }).waitFor();
    await sendAnalogSamples(mockDevice, { y: 0 }, 13);
    sendSensorInput(mockDevice, { sensor: 'fire' });
    await page.getByTestId('match-status').filter({ hasText: 'P2 차례' }).waitFor();
    sendSensorInput(mockDevice, { sensor: 'fire' });
    const finalState = await withTimeout(
      matchFinished,
      20_000,
      'Mock match did not finish.'
    );
    mockDevice.stdin.end();
    await mockOutputTask;
    const [mockExitCode] = await mockExit;
    if (mockExitCode !== 0) {
      throw new Error(`Mock Arduino exited with code ${mockExitCode}.`);
    }

    await page.getByText('P1 승리', { exact: true }).waitFor({ timeout: 20_000 });
    const p1Health = await page.getByTestId('player-P1').innerText();
    const p2Health = await page.getByTestId('player-P2').innerText();
    if (
      finalState.winner !== 'P1' ||
      !/\b100\s+HP\b/.test(p1Health) ||
      !/\b0\s+HP\b/.test(p2Health)
    ) {
      throw new Error(
        `Unexpected final match: ${JSON.stringify(finalState)}; P1="${p1Health}", P2="${p2Health}".`
      );
    }

    console.log('[e2e] PASS: real WebRTC delivered the complete P1-win match.');
  } finally {
    await browser?.close();
    await stopProcess(p2Bridge, true);
    await stopProcess(goBridge, true);
    for (const child of children.reverse()) {
      await stopProcess(child);
    }
    await rm(tempBuildDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('[e2e] FAIL:', error);
  process.exitCode = 1;
});
