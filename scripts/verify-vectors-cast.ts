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
/** Withdrawn, and still checked: a preserved record must stay true. */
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
const gate = load('funding-gate-v1.json');
job(async () =>
  expect(
    'verifier selector',
    await cast('sig', gate.verifyEligibilitySignature),
    gate.verifyEligibilitySelector,
  ),
);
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

// ---------------------------------------------------------- credit version 2

/** Written out here, not imported, so that a renamed or reordered field is noticed. */
const V2 = {
  loanTerms:
    'ZWALoanTermsV2(uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,bytes32 borrowerCommitment,address collateralToken,uint256 collateralAmount,address loanToken,uint8 loanTokenDecimals,uint256 principal,uint16 protocolFeeBps,uint8 deadlineKind,uint64 dueAt,uint64 offerExpiry)',
  loanOutcome:
    'ZWALoanOutcomeV2(uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,bytes32 loanTermsHash,address principalToken,uint8 principalDecimals,uint256 principal,uint8 outcome,uint8 deadlineKind,uint64 openedAt,uint64 dueAt,uint64 closedAt,bytes32 evidenceHash,uint64 sequence,uint64 recordVersion,bytes32 supersedes)',
  historyHead: 'ZWAHistoryHeadV2(bytes32 previousHead,bytes32 outcomeDigest)',
  repaymentRecord:
    'ZWARepaymentRecordV2(bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 policyVersion)',
  encryptionDomain:
    'ZWAEncryptionDomainV2Provisional(bytes32 scheme,uint256 hostChainId,address consumerContract,address inputSubmitter,bytes32 networkContext,bytes32 inputLayout)',
  repaymentSnapshot:
    'ZWARepaymentSnapshotV2(uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,address issuer,bytes32 encryptionDomain,uint64 encryptedInputCount,bytes32 encryptedInputsDigest,uint64 issuedAt,uint64 expiresAt)',
  eligibilityResult:
    'ZWAEligibilityResultV2(bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 snapshotVersion,bytes32 attestationDigest,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible)',
} as const;
const credit2 = load('credit-v2.json');

/** Encode by field name, so the check does not depend on key order in the JSON. */
async function structDigest(name: keyof typeof V2, value: Record<string, unknown>): Promise<string> {
  const fields = V2[name]
    .slice(V2[name].indexOf('(') + 1, -1)
    .split(',')
    .map((field) => field.split(' ') as [string, string]);
  if (Object.keys(value).length !== fields.length) throw new Error(`${name}: field count`);
  return digest(
    fields.map(([type]) => type).join(','),
    await cast('keccak', V2[name]),
    fields.map(([, key]) => value[key]),
  );
}

for (const [name, type] of Object.entries(V2)) {
  job(async () => expect(`v2 type ${name}`, await cast('keccak', type), credit2.typeHashes[name]));
}
for (const [label, name, value, expected] of [
  ['terms', 'loanTerms', credit2.terms, credit2.termsHash],
  ['flexible terms', 'loanTerms', credit2.flexibleTerms, credit2.flexibleTermsHash],
  ['domain', 'encryptionDomain', credit2.encryptionDomain, credit2.encryptionDomainDigest],
  ['snapshot', 'repaymentSnapshot', credit2.snapshot, credit2.snapshotDigest],
  ['result', 'eligibilityResult', credit2.result, credit2.resultDigest],
] as const) {
  job(async () => expect(`v2 ${label}`, await structDigest(name, value), expected));
}
for (const [i, v] of credit2.records.entries()) {
  const { outcome, ...event } = v.record;
  const { outcomeDigest } = v;
  const previousHead = i === 0 ? `0x${'00'.repeat(32)}` : credit2.records[i - 1].headAfter;
  job(async () => {
    expect(`v2 outcome ${i}`, await structDigest('loanOutcome', outcome), outcomeDigest);
    expect(
      `v2 record ${i}`,
      await structDigest('repaymentRecord', { outcomeDigest, ...event }),
      v.recordDigest,
    );
    expect(
      `v2 head ${i}`,
      await structDigest('historyHead', { previousHead, outcomeDigest }),
      v.headAfter,
    );
  });
}
const joined = (words: string[]) => `0x${words.map((word) => word.slice(2)).join('')}`;
job(async () => {
  const records = credit2.records.map((v: { recordDigest: string }) => v.recordDigest);
  expect('v2 records', await cast('keccak', joined(records)), credit2.snapshot.recordsDigest);
  expect(
    'v2 encrypted inputs',
    await cast('keccak', joined(credit2.encryptedInputs)),
    credit2.snapshot.encryptedInputsDigest,
  );
});

await Promise.all(jobs);
for (const failure of failures) console.error(`FAIL ${failure}`);
console.log(`cast cross-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0 || passed === 0) process.exitCode = 1;
