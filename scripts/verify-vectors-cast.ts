/**
 * Recompute every digest in shared/vectors with Foundry's `cast`: a third ABI
 * encoder and Keccak implementation, independent of both the TypeScript that
 * wrote the vectors and the Solidity that checks them. Offline; no RPC is used.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const cast = async (...args: string[]) => (await run('cast', args)).stdout.trim();
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../shared/vectors/${name}`, import.meta.url), 'utf8'));

let passed = 0;
const failures: string[] = [];
function expect(label: string, actual: string, expected: string): void {
  if (actual.toLowerCase() === expected.toLowerCase()) passed += 1;
  else failures.push(`${label}: cast=${actual} vector=${expected}`);
}

const ORDER_TYPES =
  'uint256,address,uint8,address,address,uint256,uint256,uint256,address,address,uint64,bytes32,uint256,uint64';
const OUTCOME_TYPES =
  'uint256,address,bytes32,bytes32,address,uint256,uint8,uint64,uint64,uint64';
const RECORD_TYPES = 'uint64,bytes32,bytes32,uint32,uint64,uint64';
const SNAPSHOT_TYPES =
  'uint256,address,uint256,address,bytes32,uint64,uint64,uint64,bytes32,bytes32,uint64,bytes32,uint64';
const TERMS_TYPES =
  'uint256,address,bytes32,bytes32,address,address,uint256,address,uint256,uint16,uint64,uint64';
const RESULT_TYPES =
  'bytes32,bytes32,bytes32,uint256,address,uint64,bytes32,uint64,uint256,address,bytes32,uint64,bool';

const encode = (types: string, typeHash: string, values: unknown[]) =>
  cast('abi-encode', `f(bytes32,${types})`, typeHash, ...values.map(String));
const digest = async (types: string, typeHash: string, values: unknown[]) =>
  cast('keccak', await encode(types, typeHash, values));

const orders = load('order-v1.json');
const create2 = load('create2-v1.json');
const credit = load('credit-v1.json');

const jobs: Promise<void>[] = [];
const job = (f: () => Promise<void>) => jobs.push(f());

job(async () => expect('order type hash', await cast('keccak', orders.typeString), orders.typeHash));
for (const v of orders.valid) {
  job(async () => {
    const encoded = await encode(ORDER_TYPES, orders.typeHash, Object.values(v.order));
    expect(`${v.name} encoding`, encoded, v.encoded);
    expect(`${v.name} commitment`, await cast('keccak', encoded), v.commitment);
  });
}
for (const v of orders.mutations) {
  job(async () =>
    expect(
      `mutation ${v.field}`,
      await digest(ORDER_TYPES, orders.typeHash, Object.values(v.order)),
      v.commitment,
    ),
  );
}
for (const v of create2.orders) {
  job(async () => {
    const preimage = `0xff${v.factory.slice(2)}${v.commitment.slice(2)}${create2.probeInitCodeHash.slice(2)}`;
    expect(`${v.name} address`, `0x${(await cast('keccak', preimage)).slice(-40)}`, v.predicted);
  });
}
for (const [i, v] of credit.records.entries()) {
  const { outcome, ...event } = v.record;
  job(async () => {
    const h = credit.typeHashes;
    expect(
      `outcome ${i}`,
      await digest(OUTCOME_TYPES, h.loanOutcome, Object.values(outcome)),
      v.outcomeDigest,
    );
    expect(
      `record ${i}`,
      await digest(`bytes32,${RECORD_TYPES}`, h.repaymentRecord, [
        v.outcomeDigest,
        ...Object.values(event),
      ]),
      v.recordDigest,
    );
    const previous = i === 0 ? `0x${'00'.repeat(32)}` : credit.records[i - 1].headAfter;
    expect(
      `history head ${i}`,
      await digest('bytes32,bytes32', h.historyHead, [previous, v.outcomeDigest]),
      v.headAfter,
    );
  });
}
for (const [label, types, typeHash, value, expected] of [
  ['snapshot', SNAPSHOT_TYPES, 'repaymentSnapshot', credit.snapshot, credit.snapshotDigest],
  ['loan terms', TERMS_TYPES, 'loanTerms', credit.terms, credit.termsHash],
  ['eligibility result', RESULT_TYPES, 'eligibilityResult', credit.result, credit.resultDigest],
] as const) {
  job(async () =>
    expect(label, await digest(types, credit.typeHashes[typeHash], Object.values(value)), expected),
  );
}

await Promise.all(jobs);
for (const failure of failures) console.error(`FAIL ${failure}`);
console.log(`cast cross-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0 || passed === 0) process.exitCode = 1;
