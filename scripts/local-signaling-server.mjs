import { createServer } from 'node:http';

const port = Number(process.env.E2E_SIGNALING_PORT ?? 4174);
const roomTtlMs = 60_000;
const rooms = new Map();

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
