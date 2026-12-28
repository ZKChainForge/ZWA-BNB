/** Serve the fixture API on loopback only: `npm run fixture-api`. */
import { createServer } from 'node:http';
import { createFixtureApi } from './fixture-api.ts';

if (process.env['NODE_ENV'] === 'production') {
  throw new Error('The fixture API must not run in production.');
}

const HOST = '127.0.0.1';
const PORT = 8787;
const FRONTEND_ORIGIN = 'http://localhost:3000';
const MAX_BODY_BYTES = 64 * 1024;
const api = createFixtureApi();

const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  // Stand in for a discarded oversized body, so the handler answers 413.
  const body = size > MAX_BODY_BYTES ? Buffer.alloc(MAX_BODY_BYTES + 1) : Buffer.concat(chunks);
  res.setHeader('access-control-allow-origin', FRONTEND_ORIGIN);
  res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const response = await api.handle(
    new Request(`http://${HOST}:${PORT}${req.url ?? '/'}`, {
      method,
      ...(hasBody ? { body } : {}),
    }),
  );
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
});

server.listen(PORT, HOST, () => {
  console.log(`FIXTURE API on http://${HOST}:${PORT} (synthetic data, funding disabled)`);
});
