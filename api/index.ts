import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { handle } from '@hono/vercel';
import { createClient } from '@libsql/client/web';

const app = new Hono().basePath('/api');

app.use('/*', cors());

const db = createClient({
  url: process.env.TURSO_DATABASE_URL!,
  authToken: process.env.TURSO_AUTH_TOKEN!,
});

let tableInitialized = false;
async function ensureTable() {
  if (tableInitialized) return;
  await db.execute(`
    CREATE TABLE IF NOT EXISTS webrtc_rooms (
      room_id TEXT PRIMARY KEY,
      offer_sdp TEXT NOT NULL,
      answer_sdp TEXT,
      created_at INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS signal_sessions (
      room_id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS signal_peers (
      room_id TEXT NOT NULL,
      peer_id TEXT NOT NULL,
      state TEXT NOT NULL,
      offer_sdp TEXT,
      answer_sdp TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (room_id, peer_id)
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS lobby_rooms (
      room_id TEXT PRIMARY KEY,
      game_mode TEXT NOT NULL,
      status TEXT NOT NULL,
      player_count INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      host_device_room_id TEXT
    )
  `);
  const lobbyColumns = await db.execute('PRAGMA table_info(lobby_rooms)');
  if (!lobbyColumns.rows.some((column) => column.name === 'host_device_room_id')) {
    await db.execute('ALTER TABLE lobby_rooms ADD COLUMN host_device_room_id TEXT');
  }
  tableInitialized = true;
}

const SIGNAL_SESSION_TTL_SECONDS = 30 * 60;
const SIGNAL_PEER_TTL_SECONDS = 5 * 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidSdp(value: unknown): boolean {
  return (typeof value === 'string' && value.length > 0) || isRecord(value);
}

function isValidPeerId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
}

function normalizeRoomId(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

async function cleanupSignalRecords(now: number) {
  const sessionThreshold = now - SIGNAL_SESSION_TTL_SECONDS;
  const peerThreshold = now - SIGNAL_PEER_TTL_SECONDS;
  await db.execute({
    sql: `DELETE FROM signal_peers
      WHERE updated_at < ?
        OR room_id IN (
          SELECT room_id FROM signal_sessions WHERE updated_at < ?
        )`,
    args: [peerThreshold, sessionThreshold],
  });
  await db.execute({
    sql: 'DELETE FROM signal_sessions WHERE updated_at < ?',
    args: [sessionThreshold],
  });
}

app.get('/health', (c) => c.json({ status: 'ok', time: Date.now() }));

// Multi-peer signaling for browser guests and other room participants.
app.post('/signal/session', async (c) => {
  await ensureTable();
  const body: unknown = await c.req.json().catch(() => null);
  if (!isRecord(body)) return c.json({ error: 'Expected a JSON object' }, 400);

  const code = normalizeRoomId(body.roomId);
  if (!/^[A-Z0-9]{2}$/.test(code)) {
    return c.json({ error: 'Invalid roomId' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const existing = await db.execute({
    sql: 'SELECT room_id FROM signal_sessions WHERE room_id = ?',
    args: [code],
  });
  if (existing.rows.length > 0) {
    return c.json({ error: 'Room code already in use' }, 409);
  }

  await db.execute({
    sql: 'INSERT INTO signal_sessions (room_id, created_at, updated_at) VALUES (?, ?, ?)',
    args: [code, now, now],
  });
  return c.json({ ok: true, roomId: code });
});

app.post('/signal/join', async (c) => {
  await ensureTable();
  const body: unknown = await c.req.json().catch(() => null);
  if (!isRecord(body)) return c.json({ error: 'Expected a JSON object' }, 400);

  const code = normalizeRoomId(body.roomId);
  const peerId = body.peerId;
  if (!/^[A-Z0-9]{2}$/.test(code) || !isValidPeerId(peerId)) {
    return c.json({ error: 'Invalid roomId or peerId' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const session = await db.execute({
    sql: 'SELECT room_id FROM signal_sessions WHERE room_id = ?',
    args: [code],
  });
  if (session.rows.length === 0) {
    return c.json({ error: 'Room not found or expired' }, 404);
  }

  await db.execute({
    sql: `INSERT INTO signal_peers
      (room_id, peer_id, state, offer_sdp, answer_sdp, created_at, updated_at)
      VALUES (?, ?, 'requested', NULL, NULL, ?, ?)
      ON CONFLICT(room_id, peer_id) DO NOTHING`,
    args: [code, peerId, now, now],
  });
  await db.execute({
    sql: 'UPDATE signal_sessions SET updated_at = ? WHERE room_id = ?',
    args: [now, code],
  });
  return c.json({ ok: true, roomId: code, peerId });
});

app.get('/signal/joins', async (c) => {
  await ensureTable();
  const code = normalizeRoomId(c.req.query('room'));
  if (!/^[A-Z0-9]{2}$/.test(code)) {
    return c.json({ error: 'Invalid room query' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const session = await db.execute({
    sql: 'SELECT room_id FROM signal_sessions WHERE room_id = ?',
    args: [code],
  });
  if (session.rows.length === 0) {
    return c.json({ error: 'Room not found or expired' }, 404);
  }

  await db.execute({
    sql: 'UPDATE signal_sessions SET updated_at = ? WHERE room_id = ?',
    args: [now, code],
  });
  await db.execute({
    sql: `UPDATE signal_peers SET updated_at = ?
      WHERE room_id = ? AND state = 'requested'`,
    args: [now, code],
  });
  const result = await db.execute({
    sql: `SELECT peer_id FROM signal_peers
      WHERE room_id = ? AND state = 'requested'
      ORDER BY created_at`,
    args: [code],
  });
  return c.json({ peers: result.rows.map((row) => row.peer_id) });
});

app.post('/signal/peer/offer', async (c) => {
  await ensureTable();
  const body: unknown = await c.req.json().catch(() => null);
  if (!isRecord(body)) return c.json({ error: 'Expected a JSON object' }, 400);

  const code = normalizeRoomId(body.roomId);
  const peerId = body.peerId;
  if (!/^[A-Z0-9]{2}$/.test(code) || !isValidPeerId(peerId) || !isValidSdp(body.sdp)) {
    return c.json({ error: 'Invalid roomId, peerId, or sdp' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const result = await db.execute({
    sql: `UPDATE signal_peers
      SET state = 'offered', offer_sdp = ?, updated_at = ?
      WHERE room_id = ? AND peer_id = ?`,
    args: [JSON.stringify(body.sdp), now, code, peerId],
  });
  if (result.rowsAffected === 0) {
    const session = await db.execute({
      sql: 'SELECT room_id FROM signal_sessions WHERE room_id = ?',
      args: [code],
    });
    return c.json(
      { error: session.rows.length === 0 ? 'Room not found or expired' : 'Peer not found' },
      404,
    );
  }
  await db.execute({
    sql: 'UPDATE signal_sessions SET updated_at = ? WHERE room_id = ?',
    args: [now, code],
  });
  return c.json({ ok: true });
});

app.get('/signal/peer/offer', async (c) => {
  await ensureTable();
  const code = normalizeRoomId(c.req.query('room'));
  const peerId = c.req.query('peerId');
  if (!/^[A-Z0-9]{2}$/.test(code) || !isValidPeerId(peerId)) {
    return c.json({ error: 'Invalid room or peerId query' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const session = await db.execute({
    sql: 'SELECT room_id FROM signal_sessions WHERE room_id = ?',
    args: [code],
  });
  if (session.rows.length === 0) {
    return c.json({ error: 'Room not found or expired' }, 404);
  }
  await db.execute({
    sql: 'UPDATE signal_sessions SET updated_at = ? WHERE room_id = ?',
    args: [now, code],
  });
  await db.execute({
    sql: 'UPDATE signal_peers SET updated_at = ? WHERE room_id = ? AND peer_id = ?',
    args: [now, code, peerId],
  });
  const result = await db.execute({
    sql: `SELECT offer_sdp FROM signal_peers
      WHERE room_id = ? AND peer_id = ? AND state IN ('offered', 'answered')`,
    args: [code, peerId],
  });
  if (result.rows.length === 0 || !result.rows[0].offer_sdp) {
    return c.body(null, 204);
  }
  return c.json({ sdp: JSON.parse(result.rows[0].offer_sdp as string) });
});

app.post('/signal/peer/answer', async (c) => {
  await ensureTable();
  const body: unknown = await c.req.json().catch(() => null);
  if (!isRecord(body)) return c.json({ error: 'Expected a JSON object' }, 400);

  const code = normalizeRoomId(body.roomId);
  const peerId = body.peerId;
  if (!/^[A-Z0-9]{2}$/.test(code) || !isValidPeerId(peerId) || !isValidSdp(body.sdp)) {
    return c.json({ error: 'Invalid roomId, peerId, or sdp' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const result = await db.execute({
    sql: `UPDATE signal_peers
      SET state = 'answered', answer_sdp = ?, updated_at = ?
      WHERE room_id = ? AND peer_id = ? AND offer_sdp IS NOT NULL`,
    args: [JSON.stringify(body.sdp), now, code, peerId],
  });
  if (result.rowsAffected === 0) {
    const peer = await db.execute({
      sql: 'SELECT offer_sdp FROM signal_peers WHERE room_id = ? AND peer_id = ?',
      args: [code, peerId],
    });
    return c.json(
      { error: peer.rows.length === 0 ? 'Peer not found' : 'Peer offer is not ready' },
      peer.rows.length === 0 ? 404 : 409,
    );
  }
  return c.json({ ok: true });
});

app.get('/signal/peer/answer', async (c) => {
  await ensureTable();
  const code = normalizeRoomId(c.req.query('room'));
  const peerId = c.req.query('peerId');
  if (!/^[A-Z0-9]{2}$/.test(code) || !isValidPeerId(peerId)) {
    return c.json({ error: 'Invalid room or peerId query' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await cleanupSignalRecords(now);
  const session = await db.execute({
    sql: 'SELECT room_id FROM signal_sessions WHERE room_id = ?',
    args: [code],
  });
  if (session.rows.length === 0) {
    return c.json({ error: 'Room not found or expired' }, 404);
  }
  const result = await db.execute({
    sql: `SELECT answer_sdp FROM signal_peers
      WHERE room_id = ? AND peer_id = ? AND answer_sdp IS NOT NULL`,
    args: [code, peerId],
  });
  if (result.rows.length === 0) {
    return c.body(null, 204);
  }
  const answerSdp = JSON.parse(result.rows[0].answer_sdp as string);
  await db.execute({
    sql: 'UPDATE signal_peers SET answer_sdp = NULL WHERE room_id = ? AND peer_id = ?',
    args: [code, peerId],
  });
  return c.json({ sdp: answerSdp });
});

// 1. [아두이노] 2글자 방 코드 + Offer 등록 (TTL 60초)
app.post('/signal/offer', async (c) => {
  await ensureTable();
  const { roomId, sdp } = await c.req.json<{ roomId: string; sdp: unknown }>();
  const code = roomId?.trim().toUpperCase();

  if (!code || code.length !== 2 || !sdp) {
    return c.json({ error: 'Invalid roomId or sdp' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const expiresThreshold = now - 60;

  // 60초가 지난 만료 방 정리
  await db.execute({
    sql: 'DELETE FROM webrtc_rooms WHERE created_at < ?',
    args: [expiresThreshold],
  });

  // 현재 유효한 방 코드가 이미 점유 중인지 확인
  const existing = await db.execute({
    sql: 'SELECT room_id FROM webrtc_rooms WHERE room_id = ?',
    args: [code],
  });

  if (existing.rows.length > 0) {
    return c.json({ error: 'Room code already in use' }, 409);
  }

  await db.execute({
    sql: 'INSERT INTO webrtc_rooms (room_id, offer_sdp, answer_sdp, created_at) VALUES (?, ?, NULL, ?)',
    args: [code, JSON.stringify(sdp), now],
  });

  return c.json({ ok: true, roomId: code });
});

// 2. [핸드폰] 2글자 방 코드로 Offer 조회
app.get('/signal/offer', async (c) => {
  await ensureTable();
  const code = c.req.query('room')?.trim().toUpperCase();
  if (!code) return c.json({ error: 'Missing room query' }, 400);

  const now = Math.floor(Date.now() / 1000);
  const res = await db.execute({
    sql: 'SELECT offer_sdp FROM webrtc_rooms WHERE room_id = ? AND created_at >= ?',
    args: [code, now - 60],
  });

  if (res.rows.length === 0) {
    return c.json({ error: 'Room not found or expired' }, 404);
  }

  return c.json({ sdp: JSON.parse(res.rows[0].offer_sdp as string) });
});

// 3. [핸드폰] Answer SDP 업로드
app.post('/signal/answer', async (c) => {
  await ensureTable();
  const { roomId, sdp } = await c.req.json<{ roomId: string; sdp: unknown }>();
  const code = roomId?.trim().toUpperCase();

  if (!code || !sdp) {
    return c.json({ error: 'Invalid payload' }, 400);
  }

  const res = await db.execute({
    sql: 'UPDATE webrtc_rooms SET answer_sdp = ? WHERE room_id = ?',
    args: [JSON.stringify(sdp), code],
  });

  if (res.rowsAffected === 0) {
    return c.json({ error: 'Room not found' }, 404);
  }

  return c.json({ ok: true });
});

// 4. [아두이노] Answer 폴링 (수신 완료 시 DB에서 즉시 삭제)
app.get('/signal/answer', async (c) => {
  await ensureTable();
  const code = c.req.query('room')?.trim().toUpperCase();
  if (!code) return c.json({ error: 'Missing room query' }, 400);

  const res = await db.execute({
    sql: 'SELECT answer_sdp FROM webrtc_rooms WHERE room_id = ? AND answer_sdp IS NOT NULL',
    args: [code],
  });

  if (res.rows.length === 0) {
    return c.body(null, 204);
  }

  const answerSdp = JSON.parse(res.rows[0].answer_sdp as string);

  await db.execute({
    sql: 'DELETE FROM webrtc_rooms WHERE room_id = ?',
    args: [code],
  });

  return c.json({ sdp: answerSdp });
});

const VALID_LOBBY_MODES = new Set(['versus-player', 'versus-bot', 'versus-arduino']);
const LOBBY_TTL_SECONDS = 90;

app.post('/lobby/rooms/create', async (c) => {
  await ensureTable();
  const body: unknown = await c.req.json().catch(() => null);
  if (!isRecord(body)) return c.json({ error: 'Expected a JSON object' }, 400);

  const code = normalizeRoomId(body.roomId);
  const hostDeviceRoomId = body.hostDeviceRoomId === undefined ||
    body.hostDeviceRoomId === null
    ? null
    : normalizeRoomId(body.hostDeviceRoomId);
  const gameMode = body.gameMode;
  if (
    !/^[A-Z0-9]{4}$/.test(code) ||
    (hostDeviceRoomId !== null && !/^[A-Z0-9]{2}$/.test(hostDeviceRoomId)) ||
    typeof gameMode !== 'string' ||
    !VALID_LOBBY_MODES.has(gameMode)
  ) {
    return c.json({ error: 'Invalid lobby room payload' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await db.execute({
    sql: 'DELETE FROM lobby_rooms WHERE updated_at < ?',
    args: [now - LOBBY_TTL_SECONDS],
  });
  const result = await db.execute({
    sql: `INSERT INTO lobby_rooms
      (room_id, game_mode, status, player_count, updated_at, host_device_room_id)
      VALUES (?, ?, 'waiting', 1, ?, ?)
      ON CONFLICT(room_id) DO NOTHING`,
    args: [code, gameMode, now, hostDeviceRoomId],
  });
  if (result.rowsAffected === 0) {
    return c.json({ error: 'Room code already in use' }, 409);
  }

  return c.json({ ok: true, roomId: code });
});

app.post('/lobby/rooms/:code/join', async (c) => {
  await ensureTable();
  const code = normalizeRoomId(c.req.param('code'));
  if (!/^[A-Z0-9]{4}$/.test(code)) {
    return c.json({ error: 'Invalid room code' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const room = await db.execute({
    sql: `SELECT room_id, game_mode, status, player_count, host_device_room_id
      FROM lobby_rooms
      WHERE room_id = ? AND updated_at >= ?`,
    args: [code, now - LOBBY_TTL_SECONDS],
  });
  if (room.rows.length === 0) {
    return c.json({ error: 'Lobby room not found or expired' }, 404);
  }
  if (typeof room.rows[0].host_device_room_id !== 'string') {
    return c.json({ error: 'Lobby host is not connected to a device room' }, 409);
  }

  const result = await db.execute({
    sql: `UPDATE lobby_rooms
      SET player_count = player_count + 1, updated_at = ?
      WHERE room_id = ? AND updated_at >= ?`,
    args: [now, code, now - LOBBY_TTL_SECONDS],
  });
  if (result.rowsAffected === 0) {
    return c.json({ error: 'Lobby room not found or expired' }, 404);
  }
  return c.json({
    ok: true,
    room_id: room.rows[0].room_id,
    game_mode: room.rows[0].game_mode,
    status: room.rows[0].status,
    player_count: Number(room.rows[0].player_count) + 1,
    host_device_room_id: room.rows[0].host_device_room_id,
  });
});

// 5. [로비] 활성 방 목록 조회
app.get('/lobby/rooms', async (c) => {
  await ensureTable();
  const threshold = Math.floor(Date.now() / 1000) - LOBBY_TTL_SECONDS;
  await db.execute({
    sql: 'DELETE FROM lobby_rooms WHERE updated_at < ?',
    args: [threshold],
  });

  const res = await db.execute({
    sql: 'SELECT room_id, game_mode, status, player_count, updated_at FROM lobby_rooms ORDER BY updated_at DESC',
  });

  return c.json({ rooms: res.rows });
});

// 6. [로비] 방 등록 또는 갱신
app.post('/lobby/rooms', async (c) => {
  await ensureTable();
  const body = await c.req.json<{
    roomId?: string;
    gameMode?: string;
    status?: string;
    playerCount?: number;
  }>();
  const code = body.roomId?.trim().toUpperCase();
  const gameMode = body.gameMode ?? 'versus-player';
  const status = body.status === 'playing' ? 'playing' : 'waiting';
  const playerCount = Number.isInteger(body.playerCount) ? Math.max(0, body.playerCount!) : 1;

  if (!code || code.length !== 4 || !VALID_LOBBY_MODES.has(gameMode)) {
    return c.json({ error: 'Invalid lobby room payload' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  await db.execute({
    sql: `
      INSERT INTO lobby_rooms (room_id, game_mode, status, player_count, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(room_id) DO UPDATE SET
        game_mode = excluded.game_mode,
        status = excluded.status,
        player_count = excluded.player_count,
        updated_at = excluded.updated_at
    `,
    args: [code, gameMode, status, playerCount, now],
  });

  return c.json({ ok: true, roomId: code });
});

// 7. [로비] 방 heartbeat 갱신
app.post('/lobby/heartbeat', async (c) => {
  await ensureTable();
  const { roomId } = await c.req.json<{ roomId?: string }>();
  const code = roomId?.trim().toUpperCase();
  if (!code) return c.json({ error: 'Missing roomId' }, 400);

  const now = Math.floor(Date.now() / 1000);
  const res = await db.execute({
    sql: 'UPDATE lobby_rooms SET updated_at = ? WHERE room_id = ? AND updated_at >= ?',
    args: [now, code, now - LOBBY_TTL_SECONDS],
  });

  if (res.rowsAffected === 0) {
    return c.json({ error: 'Lobby room not found' }, 404);
  }
  return c.json({ ok: true });
});

// 8. [로비] 방 제거
app.delete('/lobby/rooms/:code', async (c) => {
  await ensureTable();
  const code = c.req.param('code')?.trim().toUpperCase();
  if (!code) return c.json({ error: 'Missing room code' }, 400);

  await db.execute({
    sql: 'DELETE FROM lobby_rooms WHERE room_id = ?',
    args: [code],
  });
  return c.json({ ok: true });
});

export const GET = handle(app);
export const POST = handle(app);
export const DELETE = handle(app);