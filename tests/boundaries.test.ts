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
