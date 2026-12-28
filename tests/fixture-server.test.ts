/** The fixture server over a real loopback socket. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import type { Server } from 'node:http';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createFixtureServer, startFixtureServer } from '../service/src/fixture-server.ts';

const ENTRY = fileURLToPath(new URL('../service/src/fixture-server.ts', import.meta.url));
let server: Server;
let port: number;

before(async () => {
  server = await startFixtureServer({}, 0);
  port = (server.address() as AddressInfo).port;
});
after(() => new Promise((resolve) => server.close(resolve)));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
function send(method: string, path: string, body = ''): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    // Node's client omits the length for DELETE, which would corrupt the request.
    const headers = body === '' ? {} : { 'content-length': Buffer.byteLength(body) };
    const req = request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
/** Raw bytes, for requests that an HTTP client refuses to build. */
function raw(text: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    let answer = '';
    socket.on('data', (chunk) => (answer += chunk));
    socket.on('error', () => resolve(answer));
    socket.on('close', () => resolve(answer));
    socket.end(text);
  });
}
const alive = async () => assert.equal((await send('GET', '/markets')).status, 200);

test('L9: TRACE and other unusual methods are answered and do not stop the server', async () => {
  for (const method of ['TRACE', 'PROPFIND', 'LINK', 'PURGE', 'MKCOL']) {
    const { status, text } = await send(method, '/markets');
    assert.equal(status, 405, method);
    assert.equal((JSON.parse(text) as Loose).mode, 'FIXTURE');
    await alive();
  }
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal((await send(method, '/markets', '{}')).status, 405, method);
  }
  await raw('CONNECT example.com:443 HTTP/1.1\r\nHost: x\r\n\r\n');
  await alive();
});

test('L9: malformed request targets do not stop the server', async () => {
  for (const target of ['http://[', '//', '*', '/%', '/\\..', 'http://other.example/markets', '/orders/%00']) {
    const answer = await raw(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    assert.match(answer, /^HTTP\/1\.1 (400|404|401)/, target);
    await alive();
  }
  await raw('NOT HTTP\r\n\r\n');
  await alive();
});

test('an oversized body gets 413, and a connection cut half way is harmless', async () => {
  assert.equal((await send('POST', '/loans/quote', 'x'.repeat(70_000))).status, 413);
  await raw('POST /loans/quote HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n{"a"');
  await alive();
});

test('HEAD and OPTIONS have no body', async () => {
  assert.equal((await send('HEAD', '/markets')).text, '');
  const preflight = await send('OPTIONS', '/orders');
  assert.deepEqual([preflight.status, preflight.text], [204, '']);
});

test('the server listens on loopback only', () => {
  assert.equal((server.address() as AddressInfo).address, '127.0.0.1');
});

test('the fixture refuses to run in production, imported or started', () => {
  assert.throws(() => createFixtureServer({ NODE_ENV: 'production' }), /must not run in production/);
  createFixtureServer({ NODE_ENV: 'development' });
  const run = spawnSync(process.execPath, [ENTRY], {
    env: { ...process.env, NODE_ENV: 'production' },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /must not run in production/);
});
