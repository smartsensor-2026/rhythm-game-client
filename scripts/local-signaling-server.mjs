import { createServer } from 'node:http';

const port = Number(process.env.E2E_SIGNALING_PORT ?? 4174);
const roomTtlMs = 60_000;
const sessionTtlMs = 30 * 60_000;
const peerTtlMs = 5 * 60_000;
const lobbyTtlMs = 90_000;
const rooms = new Map();
const sessions = new Map();
const lobbies = new Map();

function respond(res, status, body) {
  res.writeHead(status, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
  });
  res.end(JSON.stringify(body));
}

function removeExpiredRooms() {
  const expiryTime = Date.now() - roomTtlMs;
  for (const [roomId, room] of rooms) {
    if (room.createdAt < expiryTime) rooms.delete(roomId);
  }
}

function removeExpiredSessions() {
  const now = Date.now();
  for (const [roomId, session] of sessions) {
    if (session.updatedAt < now - sessionTtlMs) {
      sessions.delete(roomId);
      continue;
    }
    for (const [peerId, peer] of session.peers) {
      if (peer.updatedAt < now - peerTtlMs) session.peers.delete(peerId);
    }
  }
}

function removeExpiredLobbies() {
  const expiryTime = Date.now() - lobbyTtlMs;
  for (const [roomId, lobby] of lobbies) {
    if (lobby.updatedAt < expiryTime) lobbies.delete(roomId);
  }
}

async function readJson(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 1_000_000) {
      throw new RangeError('Request body exceeds 1 MB.');
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function reportInvalidBody(res, error) {
  if (error instanceof RangeError) {
    respond(res, 413, { error: error.message });
    return;
  }
  if (error instanceof SyntaxError) {
    respond(res, 400, { error: error.message });
    return;
  }
  throw error;
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validPeerId(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
}

function validSdp(value) {
  return (typeof value === 'string' && value.length > 0) || isRecord(value);
}

function respondNoContent(res) {
  res.writeHead(204, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end();
}

async function handle(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
  if (req.method === 'GET' && url.pathname === '/api/health') {
    respond(res, 200, { status: 'ok' });
    return;
  }

  if (url.pathname === '/api/lobby/rooms/create' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }
    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }
    const roomId = typeof payload.roomId === 'string'
      ? payload.roomId.trim().toUpperCase()
      : '';
    const hostDeviceRoomId = payload.hostDeviceRoomId === undefined ||
      payload.hostDeviceRoomId === null
      ? null
      : typeof payload.hostDeviceRoomId === 'string'
        ? payload.hostDeviceRoomId.trim().toUpperCase()
        : '';
    const validModes = ['versus-player', 'versus-bot', 'versus-arduino'];
    if (
      !/^[A-Z0-9]{4}$/.test(roomId) ||
      (hostDeviceRoomId !== null && !/^[A-Z0-9]{2}$/.test(hostDeviceRoomId)) ||
      !validModes.includes(payload.gameMode)
    ) {
      respond(res, 400, { error: 'Invalid lobby room payload' });
      return;
    }

    removeExpiredLobbies();
    if (lobbies.has(roomId)) {
      respond(res, 409, { error: 'Room code already in use' });
      return;
    }
    const now = Date.now();
    lobbies.set(roomId, {
      gameMode: payload.gameMode,
      hostDeviceRoomId,
      status: 'waiting',
      playerCount: 1,
      updatedAt: now,
    });
    respond(res, 200, { ok: true, roomId, hostDeviceRoomId });
    return;
  }

  if (url.pathname === '/api/lobby/heartbeat' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }
    const roomId = isRecord(payload) && typeof payload.roomId === 'string'
      ? payload.roomId.trim().toUpperCase()
      : '';
    removeExpiredLobbies();
    const lobby = lobbies.get(roomId);
    if (!lobby) {
      respond(res, 404, { error: 'Lobby room not found' });
      return;
    }
    lobby.updatedAt = Date.now();
    respond(res, 200, { ok: true });
    return;
  }

  const joinLobbyMatch = url.pathname.match(/^\/api\/lobby\/rooms\/([A-Z0-9]{4})\/join$/i);
  if (joinLobbyMatch && req.method === 'POST') {
    removeExpiredLobbies();
    const roomId = joinLobbyMatch[1].toUpperCase();
    const lobby = lobbies.get(roomId);
    if (!lobby) {
      respond(res, 404, { error: 'Lobby room not found or expired' });
      return;
    }
    if (!lobby.hostDeviceRoomId) {
      respond(res, 409, { error: 'Lobby host is not connected to a device room' });
      return;
    }
    lobby.playerCount += 1;
    lobby.updatedAt = Date.now();
    respond(res, 200, {
      ok: true,
      room_id: roomId,
      game_mode: lobby.gameMode,
      status: lobby.status,
      player_count: lobby.playerCount,
      host_device_room_id: lobby.hostDeviceRoomId,
    });
    return;
  }

  if (url.pathname === '/api/signal/session' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }
    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }

    const roomId = typeof payload.roomId === 'string'
      ? payload.roomId.trim().toUpperCase()
      : '';
    if (!/^[A-Z0-9]{2}$/.test(roomId)) {
      respond(res, 400, { error: 'Invalid roomId' });
      return;
    }

    removeExpiredSessions();
    if (sessions.has(roomId)) {
      respond(res, 409, { error: 'Room code already in use' });
      return;
    }
    const now = Date.now();
    sessions.set(roomId, { createdAt: now, updatedAt: now, peers: new Map() });
    respond(res, 200, { ok: true, roomId });
    return;
  }

  if (url.pathname === '/api/signal/join' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }
    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }

    const roomId = typeof payload.roomId === 'string'
      ? payload.roomId.trim().toUpperCase()
      : '';
    const peerId = payload.peerId;
    if (!/^[A-Z0-9]{2}$/.test(roomId) || !validPeerId(peerId)) {
      respond(res, 400, { error: 'Invalid roomId or peerId' });
      return;
    }
    removeExpiredSessions();
    const session = sessions.get(roomId);
    if (!session) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }

    const now = Date.now();
    if (!session.peers.has(peerId)) {
      session.peers.set(peerId, {
        state: 'requested',
        offer: null,
        answer: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    session.updatedAt = now;
    respond(res, 200, { ok: true, roomId, peerId });
    return;
  }

  if (url.pathname === '/api/signal/joins' && req.method === 'GET') {
    const roomId = (url.searchParams.get('room') ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2}$/.test(roomId)) {
      respond(res, 400, { error: 'Invalid room query' });
      return;
    }
    removeExpiredSessions();
    const session = sessions.get(roomId);
    if (!session) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }
    const now = Date.now();
    session.updatedAt = now;
    for (const peer of session.peers.values()) {
      if (peer.state === 'requested') peer.updatedAt = now;
    }
    const peers = [...session.peers]
      .filter(([, peer]) => peer.state === 'requested')
      .map(([peerId]) => peerId);
    respond(res, 200, { peers });
    return;
  }

  if (url.pathname === '/api/signal/peer/offer' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }
    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }

    const roomId = typeof payload.roomId === 'string'
      ? payload.roomId.trim().toUpperCase()
      : '';
    const peerId = payload.peerId;
    if (!/^[A-Z0-9]{2}$/.test(roomId) || !validPeerId(peerId) || !validSdp(payload.sdp)) {
      respond(res, 400, { error: 'Invalid roomId, peerId, or sdp' });
      return;
    }
    removeExpiredSessions();
    const session = sessions.get(roomId);
    if (!session) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }
    const peer = session.peers.get(peerId);
    if (!peer) {
      respond(res, 404, { error: 'Peer not found' });
      return;
    }
    const now = Date.now();
    peer.state = 'offered';
    peer.offer = payload.sdp;
    peer.updatedAt = now;
    session.updatedAt = now;
    respond(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/api/signal/peer/offer' && req.method === 'GET') {
    const roomId = (url.searchParams.get('room') ?? '').trim().toUpperCase();
    const peerId = url.searchParams.get('peerId');
    if (!/^[A-Z0-9]{2}$/.test(roomId) || !validPeerId(peerId)) {
      respond(res, 400, { error: 'Invalid room or peerId query' });
      return;
    }
    removeExpiredSessions();
    const session = sessions.get(roomId);
    if (!session) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }
    const now = Date.now();
    session.updatedAt = now;
    const peer = session.peers.get(peerId);
    if (peer) peer.updatedAt = now;
    if (!peer?.offer) {
      respondNoContent(res);
      return;
    }
    respond(res, 200, { sdp: peer.offer });
    return;
  }

  if (url.pathname === '/api/signal/peer/answer' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }
    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }

    const roomId = typeof payload.roomId === 'string'
      ? payload.roomId.trim().toUpperCase()
      : '';
    const peerId = payload.peerId;
    if (!/^[A-Z0-9]{2}$/.test(roomId) || !validPeerId(peerId) || !validSdp(payload.sdp)) {
      respond(res, 400, { error: 'Invalid roomId, peerId, or sdp' });
      return;
    }
    removeExpiredSessions();
    const session = sessions.get(roomId);
    if (!session) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }
    const peer = session.peers.get(peerId);
    if (!peer) {
      respond(res, 404, { error: 'Peer not found' });
      return;
    }
    if (!peer.offer) {
      respond(res, 409, { error: 'Peer offer is not ready' });
      return;
    }
    const now = Date.now();
    peer.state = 'answered';
    peer.answer = payload.sdp;
    peer.updatedAt = now;
    session.updatedAt = now;
    respond(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/api/signal/peer/answer' && req.method === 'GET') {
    const roomId = (url.searchParams.get('room') ?? '').trim().toUpperCase();
    const peerId = url.searchParams.get('peerId');
    if (!/^[A-Z0-9]{2}$/.test(roomId) || !validPeerId(peerId)) {
      respond(res, 400, { error: 'Invalid room or peerId query' });
      return;
    }
    removeExpiredSessions();
    const session = sessions.get(roomId);
    if (!session) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }
    const peer = session.peers.get(peerId);
    if (!peer || peer.answer === null) {
      respondNoContent(res);
      return;
    }
    const answer = peer.answer;
    peer.answer = null;
    peer.updatedAt = Date.now();
    respond(res, 200, { sdp: answer });
    return;
  }

  if (url.pathname === '/api/signal/offer' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }

    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }

    const roomId =
      typeof payload.roomId === 'string'
        ? payload.roomId.trim().toUpperCase()
        : '';
    if (!/^[A-Z0-9]{2}$/.test(roomId) || !payload.sdp) {
      respond(res, 400, { error: 'Invalid roomId or sdp' });
      return;
    }

    removeExpiredRooms();
    if (rooms.has(roomId)) {
      respond(res, 409, { error: 'Room code already in use' });
      return;
    }

    rooms.set(roomId, {
      offer: payload.sdp,
      answer: null,
      createdAt: Date.now(),
    });
    respond(res, 200, { ok: true, roomId });
    return;
  }

  if (url.pathname === '/api/signal/offer' && req.method === 'GET') {
    removeExpiredRooms();
    const roomId = (url.searchParams.get('room') ?? '').trim().toUpperCase();
    const room = rooms.get(roomId);
    if (!room) {
      respond(res, 404, { error: 'Room not found or expired' });
      return;
    }
    respond(res, 200, { sdp: room.offer });
    return;
  }

  if (url.pathname === '/api/signal/answer' && req.method === 'POST') {
    let payload;
    try {
      payload = await readJson(req);
    } catch (error) {
      reportInvalidBody(res, error);
      return;
    }

    if (!isRecord(payload)) {
      respond(res, 400, { error: 'Expected a JSON object' });
      return;
    }

    const roomId =
      typeof payload.roomId === 'string'
        ? payload.roomId.trim().toUpperCase()
        : '';
    const room = rooms.get(roomId);
    if (!room || !payload.sdp) {
      respond(res, 404, { error: 'Room not found' });
      return;
    }
    room.answer = payload.sdp;
    respond(res, 200, { ok: true });
    return;
  }

  if (url.pathname === '/api/signal/answer' && req.method === 'GET') {
    removeExpiredRooms();
    const roomId = (url.searchParams.get('room') ?? '').trim().toUpperCase();
    const room = rooms.get(roomId);
    if (!room?.answer) {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }
    rooms.delete(roomId);
    respond(res, 200, { sdp: room.answer });
    return;
  }

  respond(res, 404, { error: 'Not found' });
}

const server = createServer((req, res) => {
  void handle(req, res).catch((error) => {
    console.error('[local signaling] request failed:', error);
    if (!res.headersSent) {
      respond(res, 500, { error: 'Internal signaling error' });
    } else {
      res.destroy(error);
    }
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`E2E signaling ready on http://127.0.0.1:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close((error) => {
      if (error) {
        console.error('[local signaling] shutdown failed:', error);
        process.exitCode = 1;
      }
    });
  });
}
