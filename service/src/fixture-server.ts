/** Serve the fixture API on loopback only: `npm run fixture-api`. */
import { createServer } from 'node:http';
import type { IncomingMessage, Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createFixtureApi, FIXTURE_AUDIENCE, fixtureError } from './fixture-api.ts';
import type { FixtureApiOptions } from './fixture-api.ts';
import { AUTH_HEADERS } from '@zwa/shared';

const HOST = '127.0.0.1';
const PORT = 8787;
const FRONTEND_ORIGIN = 'http://localhost:3000';
const MAX_BODY_BYTES = 64 * 1024;
/** The Web Request type throws on CONNECT, TRACE and TRACK, so check first. */
const METHODS = new Set(['GET', 'POST', 'HEAD', 'PUT', 'PATCH', 'DELETE']);

async function readLimited(req: IncomingMessage): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  // Stand in for a discarded oversized body, so the handler answers 413.
  return size > MAX_BODY_BYTES ? new Uint8Array(MAX_BODY_BYTES + 1) : Uint8Array.from(Buffer.concat(chunks));
}

/** Checked when the server is created, so importing this file cannot skip it. */
export function createFixtureServer(
  env: Readonly<Record<string, string | undefined>>,
  options: FixtureApiOptions = {},
): Server {
  if (env['NODE_ENV'] === 'production') {
    throw new Error('The fixture API must not run in production.');
  }
  const api = createFixtureApi(options);

  async function respond(req: IncomingMessage): Promise<Response> {
    const method = req.method ?? 'GET';
    const body = await readLimited(req);
    if (!METHODS.has(method)) {
      return fixtureError(405, 'METHOD_NOT_ALLOWED', 'Method not supported.');
    }
    const target = req.url ?? '/';
    if (!target.startsWith('/') || !URL.canParse(FIXTURE_AUDIENCE + target)) {
      return fixtureError(400, 'INVALID_URL', 'Request target is not a valid path.');
    }
    const headers = new Headers();
    for (const name of Object.values(AUTH_HEADERS)) {
      const value = req.headers[name];
      if (typeof value === 'string') headers.set(name, value);
    }
    const hasBody = method !== 'GET' && method !== 'HEAD';
    return api.handle(
      new Request(FIXTURE_AUDIENCE + target, { method, headers, ...(hasBody ? { body } : {}) }),
    );
  }

  return createServer((req, res) => {
    res.setHeader('access-control-allow-origin', FRONTEND_ORIGIN);
    res.setHeader(
      'access-control-allow-headers',
      ['content-type', ...Object.values(AUTH_HEADERS)].join(', '),
    );
    if (req.method === 'OPTIONS') {
      req.resume();
      res.writeHead(204).end();
      return;
    }
    // No request may stop the process: every failure ends in a response.
    respond(req)
      .catch(() => fixtureError(500, 'FIXTURE_ERROR', 'The fixture API failed.'))
      .then(async (response) => {
        const text = await response.text();
        if (res.destroyed) return;
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(req.method === 'HEAD' ? undefined : text);
      })
      .catch(() => res.destroy());
  });
}

/** Loopback only. There is no option to listen anywhere else. */
export function startFixtureServer(
  env: Readonly<Record<string, string | undefined>>,
  port: number = PORT,
): Promise<Server> {
  const server = createFixtureServer(env);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve(server));
  });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startFixtureServer(process.env);
  console.log(`FIXTURE API on http://${HOST}:${PORT} (synthetic data, funding disabled)`);
}
