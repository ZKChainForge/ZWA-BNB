/** The normative documents must quote the code, and links must lead somewhere. */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  API_REQUEST_V1_TYPE,
  ENDPOINT_AUTHORIZATION,
  ENDPOINTS,
  FUNDING_REQUEST_V1_TYPE,
  keccakUtf8,
  ORDER_TRANSITIONS,
  ORDER_V1_TYPEHASH,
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
      const resolved = join(dirname(file), path as string);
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
