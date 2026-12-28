/** The normative documents must quote the code, and links must lead somewhere. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { MUTATIONS } from '../scripts/mutation/mutations.ts';
import {
  API_REQUEST_V1_TYPE,
  DEFAULT_ORDER_LIFETIME_SECONDS,
  DEFAULT_ROOT_GRACE_SECONDS,
  ENDPOINT_AUTHORIZATION,
  ENDPOINTS,
  FUNDING_REQUEST_V1_TYPE,
  keccakUtf8,
  LIVE_WAIVERS_ENABLED,
  LOAN_FEE_BPS,
  MAX_ORDER_LIFETIME_SECONDS,
  MAX_ROOT_GRACE_SECONDS,
  MIN_ORDER_LIFETIME_SECONDS,
  ORDER_TRANSITIONS,
  ORDER_V1_TYPEHASH,
  PROOF_INPUT_NAMES,
  TRADE_FEE_BPS,
} from '@zwa/shared';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const typesIn = (path: string) => read(path).match(/^ZWA\w+\([^)]*\)$/gm) ?? [];

test('Group A quotes the exact type strings', () => {
  const [order, ...rest] = typesIn('docs/M00-GROUP-A-TRADING.md');
  assert.equal(keccakUtf8(order as string), ORDER_V1_TYPEHASH);
  assert.ok(read('docs/M00-GROUP-A-TRADING.md').includes(ORDER_V1_TYPEHASH));
  assert.deepEqual(rest, [FUNDING_REQUEST_V1_TYPE, API_REQUEST_V1_TYPE]);
});

test('Group B quotes the exact type strings', () => {
  const types = typesIn('docs/M00-GROUP-B-CREDIT.md');
  const { typeHashes } = JSON.parse(read('shared/vectors/credit-v2.json')) as {
    typeHashes: Record<string, string>;
  };
  assert.deepEqual(types.slice(0, 7).map(keccakUtf8), Object.values(typeHashes));
  assert.equal(types.length, 8);
  assert.ok(read('shared/solidity/ICreditSourcesV2.sol').includes(types[7] as string));
});

test('the route table lists every endpoint with its caller', () => {
  const names = { PUBLIC: 'Public', SIGNED_CALLER: 'Any signer', ORDER_OWNER: 'Order owner', BORROWER: 'Borrower', LENDER: 'Lender' };
  const rows = [
    ...read('docs/M00-SHARED-INTERFACES.md').matchAll(/^\| `((?:GET|POST) \/[^`]+)` \|[^|]+\| ([^|]+) \|$/gm),
  ].map(([, route, caller]) => `${route} ${caller}`);
  const expected = Object.entries(ENDPOINTS).map(
    ([name, e]) =>
      `${e.method} ${e.path} ${names[ENDPOINT_AUTHORIZATION[name as keyof typeof ENDPOINTS]]}`,
  );
  assert.deepEqual(rows.sort(), expected.sort());
});

test('Group A and M01 describe the same public inputs and the same adapter', () => {
  const part = (path: string) => {
    const [, text] = read(path).split('| Index | Signal | Range | Where the adapter gets it |\n') as [string, string];
    return text.slice(0, text.indexOf('in the registry.\n'));
  };
  const text = part('docs/M00-GROUP-A-TRADING.md');
  assert.equal(part('docs/M01-ELIGIBILITY-STATEMENT.md'), text);

  const rows = [...text.matchAll(/^\| (\d) \| `(\w+)` \| [^|]+ \| (.+) \|$/gm)];
  assert.deepEqual(rows.map(([, index]) => index), ['0', '1', '2', '3', '4', '5']);
  assert.deepEqual(rows.map(([, , name]) => name), PROOF_INPUT_NAMES);
  // Only the credential root comes from the prover.
  for (const [, index, , source] of rows) {
    assert.match(source as string, index === '0' ? /^\*\*Supplied by the prover\.\*\*/ : /^Derived: /);
  }
  for (const file of ['M00-GROUP-A-TRADING', 'M01-ELIGIBILITY-STATEMENT', 'M00-THREAT-MODEL', 'M00-ARCHITECTURE']) {
    assert.doesNotMatch(read(`docs/${file}.md`), /all\s+six\s+(public\s+)?inputs/, file);
  }
});

test('Group A lists every reason the gate refuses for', () => {
  const [, section] = read('docs/M00-GROUP-A-TRADING.md').split('## 11. Funding gate') as [string, string];
  const documented = new Set([...(section.split('### ')[0] as string).matchAll(/`([A-Z]\w+)`/g)].map(([, code]) => code));
  const used = new Set([...read('shared/src/funding-gate.ts').matchAll(/fail\('(\w+)'/g)].map(([, code]) => code));
  assert.ok(used.size > 20);
  for (const code of used) assert.ok(documented.has(code), code);
});

test('the approved parameters are the ones in the code', () => {
  const [, section] = read('docs/M00-GROUP-A-TRADING.md').split('## 12. Approved parameters') as [string, string];
  const row = (name: string) => new RegExp(`^\\| ${name} \\| (.+) \\|$`, 'm').exec(section)?.[1] ?? '';
  assert.match(row('Shortest order lifetime'), new RegExp(`^${MIN_ORDER_LIFETIME_SECONDS / 60n} minutes`));
  assert.match(row('Default order lifetime'), new RegExp(`^${DEFAULT_ORDER_LIFETIME_SECONDS / 3600n} hours`));
  assert.match(row('Longest order lifetime'), new RegExp(`^${MAX_ORDER_LIFETIME_SECONDS / 3600n} hours`));
  assert.match(row('Trading fee'), new RegExp(`^${TRADE_FEE_BPS} basis points`));
  assert.match(row('Lending fee'), new RegExp(`^${LOAN_FEE_BPS} basis points`));
  assert.match(row('Root grace'), /^Zero by default\. At most one hour/);
  assert.deepEqual([DEFAULT_ROOT_GRACE_SECONDS, MAX_ROOT_GRACE_SECONDS], [0n, 3_600n]);
  assert.match(row('Treasury'), /Not named yet/);
});

test('Group B lists the waiver requirements of the manifest, with the same state', () => {
  assert.equal(LIVE_WAIVERS_ENABLED, false);
  const [, section] = read('docs/M00-GROUP-B-CREDIT.md').split('## 10. Before any live waiver') as [string, string];
  const rows = [...section.matchAll(/^\| ([A-Z]\w+) \| .+ \| (Yes|No) \|$/gm)].map(([, id, met]) => [id, met === 'Yes']);
  const { groups } = JSON.parse(read('shared/interface-groups.json')) as {
    groups: { B: { waiverRequirements: { id: string; met: boolean }[] } };
  };
  assert.deepEqual(rows, groups.B.waiverRequirements.map(({ id, met }) => [id, met]));
});

test('README states the number of mutations', () => {
  assert.ok(read('README.md').includes(`in ${MUTATIONS.length} ways`));
});

test('the state table lists exactly the possible transitions', () => {
  const section = read('docs/M00-GROUP-A-TRADING.md').split('## 10. Order states')[1] as string;
  const rows = [...section.matchAll(/^\| `(\w+)` \| (.+) \|$/gm)];
  assert.equal(rows.length, Object.keys(ORDER_TRANSITIONS).length);
  for (const [, state, targets] of rows) {
    const documented = [...(targets as string).matchAll(/`(\w+)`/g)].map(([, target]) => target);
    const actual = Object.values(ORDER_TRANSITIONS[state as keyof typeof ORDER_TRANSITIONS]);
    const leaving = [...new Set(actual)].filter((target) => target !== state);
    assert.deepEqual(documented.sort(), leaving.sort(), state);
  }
});

test('every relative link in the documents resolves', () => {
  const files = ['README.md', 'docs/evidence/m00-audit/README.md'].concat(
    readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`),
  );
  const slug = (heading: string) => heading.toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s/g, '-');
  let checked = 0;
  for (const file of files) {
    for (const [, target] of read(file).matchAll(/\]\((?!https?:)([^)]+)\)/g)) {
      const [path, anchor] = (target as string).split('#');
      // A link such as #11-funding-gate points into the same file.
      const resolved = path === '' ? file : join(dirname(file), path as string);
      assert.ok(existsSync(join(ROOT, resolved)), `${file} -> ${target}`);
      if (anchor !== undefined) {
        const headings = [...read(resolved).matchAll(/^#+ (.+)$/gm)].map(([, h]) => slug(h as string));
        assert.ok(headings.includes(anchor), `${file} -> ${target}`);
      }
      checked += 1;
    }
  }
  assert.ok(checked > 15);
});
