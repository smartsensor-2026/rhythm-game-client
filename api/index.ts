import { Hono } from 'hono';
import { handle } from '@hono/vercel';

const app = new Hono().basePath('/api');

app.get('/health', (c) => {
  return c.json({ status: 'ok', timestamp: Date.now() });
});

app.post('/signal', async (c) => {
  const body = await c.req.json<{
    roomId: string;
    type: 'offer' | 'answer' | 'ice';
    payload: unknown;
  }>();

  return c.json({ received: true, roomId: body.roomId, type: body.type });
});

export const GET = handle(app);
export const POST = handle(app);