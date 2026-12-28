/** Production configuration, redaction and secret scanning. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { keccakUtf8, LOAN_FEE_BPS, TRADE_FEE_BPS } from '@zwa/shared';
import type { Hex } from '@zwa/shared';
import { assertLiveConfig, PROBE_INIT_CODE_HASH } from '../service/src/live-config.ts';
import type { LiveConfig } from '../service/src/live-config.ts';
import { REDACTED, redact, redactText } from '../service/src/redact.ts';
import { loadVectors, rejectsWith } from './helpers.ts';

// ---------------------------------------------------------- configuration

const address = (label: string): Hex => `0x${keccakUtf8(label).slice(-40)}`;
const HASH = keccakUtf8('some reviewed init code');
const good: LiveConfig = {
  mode: 'LIVE',
  chainId: '97',
  factory: address('factory'),
  initCodeHash: HASH,
  observed: { chainId: '97', initCodeHash: HASH },
  settlementToken: address('usdt'),
  feeRecipient: address('fees'),
  policyRoot: '12345',
  tradeFeeBps: 20,
  loanFeeBps: 50,
  creditWaiverEnabled: false,
};

test('a complete live configuration is accepted', () => {
  assertLiveConfig(good);
  assertLiveConfig({ ...good, chainId: '56', observed: { ...good.observed, chainId: '56' } });
  assert.equal(BigInt(good.tradeFeeBps), TRADE_FEE_BPS);
  assert.equal(BigInt(good.loanFeeBps), LOAN_FEE_BPS);
});

test('the probe hash in the guard is the one in the vectors', () => {
  assert.equal(PROBE_INIT_CODE_HASH, loadVectors('create2-v1.json').probeInitCodeHash);
});

const EMPTY = 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470';
const unsafe: [string, object][] = [
  ['fixture mode', { mode: 'FIXTURE' }],
  ['missing mode', { mode: undefined }],
  ['unsupported chain', { chainId: '1', observed: { ...good.observed, chainId: '1' } }],
  ['RPC on another chain', { observed: { ...good.observed, chainId: '56' } }],
  ['test probe init code', { initCodeHash: PROBE_INIT_CODE_HASH, observed: { chainId: '97', initCodeHash: PROBE_INIT_CODE_HASH } }],
  ['empty init code', { initCodeHash: `0x${EMPTY}`, observed: { chainId: '97', initCodeHash: `0x${EMPTY}` } }],
  ['factory with other init code', { observed: { ...good.observed, initCodeHash: keccakUtf8('x') } }],
  ['synthetic factory', { factory: `0x${'fa'.repeat(20)}` }],
  ['zero factory', { factory: `0x${'00'.repeat(20)}` }],
  ['precompile as factory', { factory: `0x${'00'.repeat(19)}09` }],
  ['missing fee recipient', { feeRecipient: undefined }],
  ['fee recipient equal to the factory', { feeRecipient: good.factory }],
  ['zero policy root', { policyRoot: '0' }],
  ['other trade fee', { tradeFeeBps: 21 }],
  ['other loan fee', { loanFeeBps: 0 }],
  ['waiver while credit is provisional', { creditWaiverEnabled: true }],
];
for (const [name, patch] of unsafe) {
  test(`live configuration refused: ${name}`, () => {
    rejectsWith('UnsafeLiveConfig', () => assertLiveConfig({ ...good, ...patch } as LiveConfig));
  });
}

// -------------------------------------------------------------- redaction

test('structured redaction hides everything it does not know', () => {
  const secret = 'do-not-log-this';
  const shown = redact({
    state: 'FUNDED',
    method: 'POST',
    order: { chainId: '97', recipient: address('r'), nonce: HASH },
    zcashRefundAddress: 'u1private',
    status: `Bearer ${secret}`,
    list: [secret, { proof: '0xdeadbeef' }],
    futureField: secret,
  });
  assert.deepEqual(shown, {
    state: 'FUNDED',
    method: 'POST',
    order: { chainId: '97', recipient: REDACTED, nonce: REDACTED },
    zcashRefundAddress: REDACTED,
    status: REDACTED,
    list: [REDACTED, { proof: REDACTED }],
    futureField: REDACTED,
  });
});

test('text redaction hides keys, tokens, addresses and credentials', () => {
  const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJl'].join('.');
  const message = `rpc https://${'user'}:${'pass'}@node.example failed for ${address('r')} key ${HASH} token ${jwt} refund u1${'q'.repeat(60)}`;
  const shown = redactText(message);
  for (const part of ['pass', address('r').slice(2), HASH.slice(2), jwt, 'q'.repeat(20)]) {
    assert.ok(!shown.includes(part), part);
  }
  assert.match(shown, /^rpc .*@node\.example failed for /);
});

// ---------------------------------------------------------- secret scanner

const SCANNER = fileURLToPath(new URL('../scripts/check-secrets.ts', import.meta.url));
const repo = mkdtempSync(join(tmpdir(), 'zwa-scan-'));
after(() => rmSync(repo, { recursive: true, force: true }));
execFileSync('git', ['init', '-q'], { cwd: repo });

function scan(path: string, content: string): { failed: boolean; output: string } {
  const file = join(repo, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  const run = spawnSync(process.execPath, [SCANNER, repo], { encoding: 'utf8' });
  rmSync(file);
  return { failed: run.status !== 0, output: run.stdout + run.stderr };
}

// Assembled at run time, so that this file contains none of them.
const KEY = keccakUtf8('not a real key').slice(2);
// The published BIP-39 test phrase.
const words = `${'legal winner thank year wave sausage worth useful '}${'legal winner thank yellow'}`;
const planted: [string, string, string, string][] = [
  ['bare hex key', 'src/a.ts', `export const signer = '0x${KEY}';`, KEY],
  ['bare hex key without prefix', 'src/a.ts', `const k = "${KEY}"`, KEY],
  ['hex key in upper case', 'notes.md', KEY.toUpperCase(), KEY.toUpperCase()],
  ['named key', 'config.yml', ['PRIVATE', 'KEY: abc123'].join('_'), 'abc123'],
  ['password', 'config.ts', ['DB_PASS', 'WORD = "hunter2"'].join(''), 'hunter2'],
  ['mnemonic', 'src/a.ts', `const m = '${words}';`, words],
  ['URL credentials', 'src/a.ts', `fetch('https://${'me'}:${'topsecret'}@rpc.example')`, 'topsecret'],
  ['PEM block', 'a.txt', ['-----BEGIN', 'PRIVATE KEY-----'].join(' '), '-----'],
  ['GitHub token', 'a.txt', ['ghp', 'a1B2'.repeat(9)].join('_'), 'a1B2a1B2'],
  ['environment file', '.env', 'X=1', 'X=1'],
  ['nested environment file', 'app/.env.local', 'X=1', 'X=1'],
  ['proving key', 'circuits/a.zkey', 'x', '\u0000'],
  ['trusted setup file', 'circuits/a.ptau', 'x', '\u0000'],
  ['keystore', 'keystore/one', '{}', '{}'],
];
for (const [name, path, content, value] of planted) {
  test(`scanner refuses a ${name} without printing it`, () => {
    const { failed, output } = scan(path, content);
    assert.equal(failed, true, output);
    assert.ok(output.includes(path));
    assert.ok(!output.includes(value), 'the value was printed');
  });
}

test('scanner accepts ordinary code, repeated-byte fixtures and shared vectors', () => {
  for (const [path, content] of [
    ['src/a.ts', `const zero = '0x${'00'.repeat(32)}'; const x = '0x${'ab'.repeat(32)}';`],
    ['src/b.ts', `const address = '${address('r')}';`],
    ['.env.example', ['PRIVATE', 'KEY='].join('_')],
    ['shared/vectors/a.json', `{"digest":"0x${KEY}"}`],
  ] as const) {
    const { failed, output } = scan(path, content);
    assert.equal(failed, false, output);
  }
});
