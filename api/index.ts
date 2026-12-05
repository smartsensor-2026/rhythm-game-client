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
  tableInitialized = true;
}

app.get('/health', (c) => c.json({ status: 'ok', time: Date.now() }));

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

export const GET = handle(app);
export const POST = handle(app);