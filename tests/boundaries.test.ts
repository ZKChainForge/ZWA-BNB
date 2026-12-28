/** Repository rules that code review alone tends to miss. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'build', 'out', 'cache', 'lib', '.next']);

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : files(path);
    return [path];
  });
}
const RELEASE_DIRS = ['app', 'service', 'shared', 'credit', 'circuits', 'contracts/src'];
const release = RELEASE_DIRS.flatMap(files).filter((f) => /\.(ts|tsx|js|mjs|sol|circom)$/.test(f));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

test('release code never imports the plaintext credit oracle or anything under tests', () => {
  assert.ok(release.length > 10);
  for (const path of release) {
    const imports = read(path).match(/^\s*(import|export|include)\b.*$/gm) ?? [];
    for (const line of imports) {
      assert.doesNotMatch(line, /credit-oracle|\btests?\//, relative(ROOT, path));
    }
  }
});

test('release code contains no mock, stub or fake verifier', () => {
  for (const path of release) {
    assert.doesNotMatch(read(path), /\b(Mock|Stub|Fake|AlwaysTrue)[A-Z]?\w*/, path);
  }
});

test('the fixture API has no network, wallet, signer or environment access', () => {
  for (const path of ['service/src/fixture-api.ts', 'service/src/fixture-data.ts']) {
    const code = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /\bfetch\(|process\.env|privateKey|signTransaction|node:net/, path);
  }
});

test('shared value code uses no floating-point parsing', () => {
  for (const path of files('shared/src')) {
    assert.doesNotMatch(read(path), /parseFloat|toFixed|Number\((?!\.)/, path);
  }
});

test('no ZK setup artifacts are present in the source tree', () => {
  const all = ['circuits', 'shared', 'service', 'contracts', 'tests', 'credit', 'app'].flatMap(files);
  assert.deepEqual(all.filter((f) => /\.(zkey|ptau|wtns|r1cs)$/.test(f)), []);
});

test('no treasury address is written down, only the name of the setting', () => {
  assert.match(read('.env.example'), /^ZWA_TREASURY_ADDRESS=$/m);
  for (const path of [...release, ...files('scripts'), ...files('contracts/script')]) {
    for (const line of read(path).split('\n')) {
      if (/treasury/i.test(line)) assert.doesNotMatch(line, /0x[0-9a-fA-F]{40}/, path);
    }
  }
});

test('only the gate creates funding, and only liveOrderResponse shows it', () => {
  const allowed = ['shared/src/funding-gate.ts', 'shared/src/api/live-order.ts', 'shared/src/api/schemas.ts'];
  for (const path of release.filter((file) => /\.tsx?$/.test(file) && !allowed.includes(file))) {
    const code = read(path).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /canFund:(?!\s*false\b)/, path);
    assert.doesNotMatch(code, /provider:\s*'(NEAR_INTENTS_1CLICK|DIRECT_TOKEN_TRANSFER)'/, path);
    assert.doesNotMatch(code, /assertIssuable\(/, path);
  }
});

test('the refund rule does not know the funding gate, roots, proofs or verifiers', () => {
  const imports = read('shared/src/order-policy.ts').match(/from '[^']+'/g);
  assert.deepEqual(imports, ["from './encoding.ts'", "from './errors.ts'", "from './fees.ts'", "from './order.ts'", "from './order.ts'"]);
});

test('test-only reference contracts are never used outside tests', () => {
  const reference = files('contracts/test/conformance/reference');
  assert.ok(reference.length >= 3);
  for (const path of reference) {
    assert.match(read(path), /TEST ONLY/, path);
    for (const [, name] of read(path).matchAll(/^contract (\w+)/gm)) assert.match(name as string, /^Test/);
  }
  const scripts = files('contracts/script').filter((path) => path.endsWith('.sol'));
  for (const path of [...release, ...scripts]) assert.doesNotMatch(read(path), /conformance\/reference/, path);
});

test('the credit verifier is only ever called through the bounded call library', () => {
  for (const path of release.filter((file) => file.endsWith('.sol'))) {
    const code = read(path).replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    assert.doesNotMatch(code, /\.verifyResult\s*\(/, path);
    assert.doesNotMatch(code, /\btry\b/, path);
  }
});

test('the refund rule has no parameter that could block a refund', () => {
  const source = read('shared/solidity/OrderPolicyV1.sol');
  const parameters = /function requireRefundable\(([\s\S]*?)\)/.exec(source)?.[1];
  assert.deepEqual(
    parameters?.split(',').map((part) => part.trim().replace(/\s+/g, ' ')),
    ['OrderV1 memory o', 'uint256 chainId', 'address factory', 'uint256 timestamp', 'bool executed'],
  );
});

test('our own packages resolve inside the repository and never from the public registry', () => {
  // A version mismatch makes npm look for @zwa/... on the registry, where anybody
  // could publish that name.
  const lock = (JSON.parse(read('package-lock.json')) as {
    packages: Record<string, { version?: string; link?: boolean; resolved?: string }>;
  }).packages;
  const versionOf = new Map<string, string>();
  const manifests = ['shared', 'service'].map((dir) => {
    const manifest = JSON.parse(read(`${dir}/package.json`)) as {
      name: string;
      version: string;
      dependencies?: Record<string, string>;
    };
    versionOf.set(manifest.name, manifest.version);
    assert.equal(lock[dir]?.version, manifest.version);
    assert.deepEqual(lock[`node_modules/${manifest.name}`], { resolved: dir, link: true });
    return manifest;
  });
  for (const { name, dependencies } of manifests) {
    for (const [dependency, range] of Object.entries(dependencies ?? {})) {
      if (dependency.startsWith('@zwa/')) assert.equal(range, versionOf.get(dependency), name);
    }
  }
});
