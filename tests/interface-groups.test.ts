/** The two interface groups are accepted separately, so A must not depend on B. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { LIVE_WAIVERS_ENABLED } from '@zwa/shared';
import type { Manifest } from '../scripts/interface-groups.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const sha256 = (path: string) =>
  createHash('sha256').update(readFileSync(join(ROOT, path))).digest('hex');
const { groups } = JSON.parse(read('shared/interface-groups.json')) as Manifest;
const groupOf = new Map(
  Object.entries(groups).flatMap(([name, { files }]) =>
    Object.keys(files).map((file) => [file, name] as const),
  ),
);

test('every shared file belongs to exactly one group', () => {
  const listed = Object.values(groups).flatMap(({ files }) => Object.keys(files));
  assert.equal(new Set(listed).size, listed.length);
  const present = ['shared/solidity', 'shared/src', 'shared/vectors'].flatMap((dir) =>
    readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(ROOT.length)),
  );
  assert.deepEqual(present.filter((file) => !groupOf.has(file)), []);
  assert.deepEqual(
    listed.filter((file) => file.startsWith('shared/') && !present.includes(file)),
    [],
  );
});

test('recorded hashes match the files', () => {
  for (const [name, { files }] of Object.entries(groups)) {
    for (const [file, hash] of Object.entries(files)) {
      assert.equal(sha256(file), hash, `group ${name}: ${file}`);
    }
  }
});

test('group A imports nothing from group B, the API or anything withdrawn', () => {
  const allowed: Record<string, string[]> = { COMMON: ['COMMON'], A: ['COMMON', 'A'], B: ['COMMON', 'A', 'B'] };
  let checked = 0;
  for (const [file, group] of groupOf) {
    const permitted = allowed[group];
    if (permitted === undefined || !/\.(ts|sol)$/.test(file)) continue;
    for (const [, target] of read(file).matchAll(/from\s+["'](\.[^"']+)["']/g)) {
      const imported = groupOf.get(normalize(join(dirname(file), target as string)));
      assert.ok(imported !== undefined && permitted.includes(imported), `${file} -> ${target}`);
      checked += 1;
    }
  }
  assert.ok(checked > 30);
});

test('group B is provisional with every waiver requirement open, and nothing is marked approved here', () => {
  assert.equal(groups['B']?.status, 'PROVISIONAL');
  const requirements = groups['B']?.waiverRequirements ?? [];
  assert.deepEqual(
    requirements.map(({ id }) => id),
    ['V01', 'A01', 'ENROLLMENT', 'OUTCOMES', 'INPUT_BINDING', 'CONSUMPTION', 'ISSUER_TRUST'],
  );
  // Meeting them does not enable anything by itself. Mahesh decides.
  assert.equal(groups['B']?.liveWaiversEnabled, LIVE_WAIVERS_ENABLED);
  assert.ok(!LIVE_WAIVERS_ENABLED || requirements.every(({ met }) => met));
  for (const { status } of Object.values(groups)) assert.notEqual(status, 'FROZEN');
});

/**
 * SHA-256 at audited commit 47ce5d0. The audit verified these encodings, and no
 * remediation may change them.
 */
const AUDITED = {
  'shared/src/order.ts': '7119f6070f9d2615',
  'shared/src/create2.ts': 'e615beb0b786e73c',
  'shared/src/proof-inputs.ts': 'a27dc3f0116d6b28',
  'shared/src/encoding.ts': '7c5fd6cdb034eacb',
  'shared/solidity/OrderV1.sol': '7c64109d715c47dd',
  'shared/solidity/OrderAddressV1.sol': '722ec9787cb9ac35',
  'shared/vectors/order-v1.json': '4e3a7efe20e80686',
  'shared/vectors/create2-v1.json': '5780e507354e33e8',
  'shared/vectors/proof-inputs-v1.json': '57fe8e1a6e550569',
  'shared/vectors/fees-v1.json': 'a10534f162313932',
  'shared/vectors/credit-v1.json': '723d04db922bcdb9',
};

test('encodings that passed the audit are byte-identical', () => {
  for (const [file, prefix] of Object.entries(AUDITED)) {
    assert.equal(sha256(file).slice(0, 16), prefix, file);
  }
});

/**
 * M00-R2 corrected a wrong comment about public input 0 in these two. The hash is
 * of the audited file without comments, so the code itself is still the audited one.
 */
const AUDITED_CODE = {
  'shared/solidity/EligibilityInputsV1.sol': '49dbe767c32db022',
  'shared/solidity/IEligibilityVerifierV1.sol': '9d43fc496fac7b80',
};

test('the audited verifier interface changed in comments only', () => {
  for (const [file, prefix] of Object.entries(AUDITED_CODE)) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/\s+/g, ' ').trim();
    assert.equal(createHash('sha256').update(code).digest('hex').slice(0, 16), prefix, file);
  }
});

test('preserved audit evidence is unchanged', () => {
  const lines = read('docs/evidence/m00-audit/SHA256SUMS').trim().split('\n');
  const listed = lines.map((line) => line.split('  ') as [string, string]);
  for (const [hash, file] of listed) assert.equal(sha256(`docs/evidence/m00-audit/${file}`), hash, file);
  const tracked = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', 'docs/evidence/m00-audit'],
    { cwd: ROOT, encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .map((file) => file.slice('docs/evidence/m00-audit/'.length))
    .filter((file) => file !== 'SHA256SUMS' && file !== 'README.md');
  assert.deepEqual(tracked.sort(), listed.map(([, file]) => file).sort());
});
