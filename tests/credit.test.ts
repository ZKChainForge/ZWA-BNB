import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  CREDIT_POLICY_V1,
  eligibilityResultDigest,
  EMPTY_HISTORY_HEAD,
  evaluateWaiver,
  fromHex,
  isQualifyingPrincipal,
  keccak,
  loanOutcomeDigest,
  loanProtocolFee,
  loanTermsHash,
  nextHistoryHead,
  OUTCOME,
  parseLoanOutcome,
  recordsDigest,
  recoverSigner,
  repaymentRecordDigest,
  repaymentSnapshotDigest,
  toHex,
  verifyRepaymentSnapshot,
} from '@zwa/shared';
import type { Hex, SnapshotContext, WaiverRequest } from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';
import { creditOracle } from './reference/credit-oracle.ts';

const vectors = loadVectors('credit-v1.json');

// ------------------------------------------------------ threshold (oracle)

for (const [onTime, total, expected] of [
  [2n, 2n, 'INSUFFICIENT_HISTORY'],
  [3n, 3n, 'ELIGIBLE'],
  [3n, 4n, 'INELIGIBLE'],
  [4n, 5n, 'ELIGIBLE'],
  [79n, 100n, 'INELIGIBLE'],
  [80n, 100n, 'ELIGIBLE'],
] as const) {
  test(`MANDATORY ${onTime}/${total} on time -> ${expected}`, () => {
    assert.equal(creditOracle(onTime, total), expected);
  });
}

for (const { onTime, total, expected } of vectors.thresholds) {
  test(`threshold vector ${onTime}/${total} -> ${expected}`, () => {
    assert.equal(creditOracle(BigInt(onTime), BigInt(total)), expected);
  });
}

test('oracle rejects impossible counts', () => {
  for (const [onTime, total] of [[-1n, 3n], [4n, 3n], [0n, -1n], [1n, 1_000_001n]] as const) {
    assert.throws(() => creditOracle(onTime, total), RangeError);
  }
});

test('the integer comparison equals the exact 80% ratio for every total up to 300', () => {
  for (let total = 3n; total <= 300n; total += 1n) {
    for (let onTime = 0n; onTime <= total; onTime += 1n) {
      const exact = onTime * 100n >= total * 80n;
      assert.equal(creditOracle(onTime, total) === 'ELIGIBLE', exact);
    }
  }
});

test('the counter cap keeps the comparison inside 32 bits', () => {
  assert.ok(
    CREDIT_POLICY_V1.thresholdDenominator * CREDIT_POLICY_V1.maxQualifyingLoans < 1n << 32n,
  );
});

for (const { decimals, principal, qualifying } of vectors.principalThresholds) {
  test(`principal ${principal} with ${decimals} decimals qualifies: ${qualifying}`, () => {
    assert.equal(isQualifyingPrincipal(BigInt(principal), decimals), qualifying);
  });
}

// --------------------------------------------------------------- digests

test('record, head, snapshot, terms and result digests match the vectors', () => {
  let head: Hex = EMPTY_HISTORY_HEAD;
  for (const v of vectors.records) {
    assert.equal(loanOutcomeDigest(v.record.outcome), v.outcomeDigest);
    assert.equal(repaymentRecordDigest(v.record), v.recordDigest);
    head = nextHistoryHead(head, v.outcomeDigest);
    assert.equal(head, v.headAfter);
  }
  assert.equal(repaymentSnapshotDigest(vectors.snapshot), vectors.snapshotDigest);
  assert.equal(loanTermsHash(vectors.terms), vectors.termsHash);
  assert.equal(eligibilityResultDigest(vectors.result), vectors.resultDigest);
});

/** A different, still valid value for any field of the flat credit structs. */
function bump(value: unknown): unknown {
  if (typeof value === 'boolean') return !value;
  const text = value as string;
  if (!text.startsWith('0x')) return (BigInt(text) + 1n).toString();
  return `0x${(BigInt(text) ^ 1n).toString(16).padStart(text.length - 2, '0')}`;
}

for (const [name, value, digest] of [
  ['repayment snapshot', vectors.snapshot, repaymentSnapshotDigest],
  ['loan terms', vectors.terms, loanTermsHash],
  ['eligibility result', vectors.result, eligibilityResultDigest],
] as [string, Record<string, unknown>, (v: unknown) => Hex][]) {
  test(`mutating any field of the ${name} changes its digest`, () => {
    const seen = new Set([digest(value)]);
    for (const key of Object.keys(value)) seen.add(digest({ ...value, [key]: bump(value[key]) }));
    assert.equal(seen.size, Object.keys(value).length + 1);
  });
}

test('mutating any field of a record or its outcome changes the record digest', () => {
  const { record } = vectors.records[3]; // LIQUIDATED: no due-date coupling
  const seen = new Set([repaymentRecordDigest(record)]);
  let count = 1;
  for (const key of Object.keys(record)) {
    if (key === 'outcome') continue;
    seen.add(repaymentRecordDigest({ ...record, [key]: bump(record[key]) }));
    count += 1;
  }
  for (const key of Object.keys(record.outcome)) {
    const changed = key === 'outcome' ? OUTCOME.DEFAULT : bump(record.outcome[key]);
    seen.add(repaymentRecordDigest({ ...record, outcome: { ...record.outcome, [key]: changed } }));
    count += 1;
  }
  assert.equal(seen.size, count);
});

// ---------------------------------------------------------- outcome rules

test('only the four terminal outcomes are accepted', () => {
  const { outcome } = vectors.records[3].record;
  assert.deepEqual(OUTCOME, { ON_TIME: '1', LATE: '2', DEFAULT: '3', LIQUIDATED: '4' });
  for (const bad of ['0', '5', '255', '256', 'ON_TIME', 'PARTIAL', 1, null]) {
    rejectsWith('InvalidOutcome', () => parseLoanOutcome({ ...outcome, outcome: bad }));
  }
});

test('punctuality claims must agree with an enforceable due date', () => {
  const { outcome } = vectors.records[0].record; // ON_TIME, closed 1 s early
  parseLoanOutcome({ ...outcome, closedAt: outcome.dueAt });
  const late = String(BigInt(outcome.dueAt) + 1n);
  rejectsWith('InconsistentOutcome', () => parseLoanOutcome({ ...outcome, closedAt: late }));
  rejectsWith('InconsistentOutcome', () => parseLoanOutcome({ ...outcome, dueAt: '0' }));
  rejectsWith('InconsistentOutcome', () => parseLoanOutcome({ ...outcome, outcome: '2' }));
});

// ------------------------------------------------------ snapshot acceptance

// Ephemeral keys, generated per run and never written anywhere.
const issuerKey = secp256k1.utils.randomSecretKey();
const strangerKey = secp256k1.utils.randomSecretKey();
const addressOf = (key: Uint8Array): Hex =>
  `0x${keccak(secp256k1.getPublicKey(key, false).slice(1)).slice(-40)}`;

function sign(digest: Hex, key: Uint8Array): Hex {
  const bytes = secp256k1.sign(fromHex(digest), key, { prehash: false, format: 'recovered' });
  const [recovery, ...rs] = bytes;
  return toHex(Uint8Array.from([...rs, 27 + (recovery as number)]));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const goodRecords: Loose[] = vectors.records.map((v: Loose) => v.record);
const goodHead: Hex = vectors.snapshot.historyHead;

const context = (patch: Partial<SnapshotContext> = {}): SnapshotContext => ({
  consumerChainId: vectors.snapshot.consumerChainId,
  consumerContract: vectors.snapshot.consumerContract,
  authorizedIssuers: [addressOf(issuerKey)],
  approvedSources: [
    {
      chainId: vectors.snapshot.sourceChainId,
      contract: vectors.snapshot.sourceContract,
      principalToken: goodRecords[0].outcome.principalToken,
      principalDecimals: 18,
    },
  ],
  policyVersion: '1',
  lastSnapshotVersion: 6n,
  sourceHistory: { count: 4n, head: goodHead },
  ...patch,
});

const headOf = (records: Loose[]): Hex =>
  records.reduce(
    (head: Hex, r) => nextHistoryHead(head, loanOutcomeDigest(r.outcome)),
    EMPTY_HISTORY_HEAD,
  );

/** Build a snapshot that is internally consistent for `records`, then sign it. */
function submission(records: Loose[], patch: Loose = {}, key = issuerKey) {
  const snapshot = {
    ...vectors.snapshot,
    recordCount: String(records.length),
    historyHead: headOf(records),
    recordsDigest: recordsDigest(records),
    ...patch,
  };
  return { snapshot, records, signature: sign(repaymentSnapshotDigest(snapshot), key) };
}

const withOutcome = (r: Loose, patch: Loose) => ({ ...r, outcome: { ...r.outcome, ...patch } });

test('accepts a complete, authorized snapshot and marks qualifying loans', () => {
  const validated = verifyRepaymentSnapshot(submission(goodRecords), context());
  assert.deepEqual(
    validated.map((v) => v.qualifying),
    [true, true, false, true],
  );
});

test('unauthorized issuer is rejected', () => {
  rejectsWith('UnauthorizedIssuer', () =>
    verifyRepaymentSnapshot(submission(goodRecords, {}, strangerKey), context()),
  );
});

test('altering a signed snapshot or its signature is rejected', () => {
  const s = submission(goodRecords);
  rejectsWith('UnauthorizedIssuer', () =>
    verifyRepaymentSnapshot({ ...s, snapshot: { ...s.snapshot, snapshotVersion: '8' } }, context()),
  );
  for (const signature of ['0x', `${s.signature.slice(0, -2)}1d`, null, `0x${'00'.repeat(65)}`]) {
    rejectsWith('InvalidSignature', () => verifyRepaymentSnapshot({ ...s, signature }, context()));
  }
});

test('high-s signatures are rejected', () => {
  const digest = vectors.snapshotDigest as Hex;
  const good = sign(digest, issuerKey);
  assert.equal(recoverSigner(digest, good), addressOf(issuerKey));
  const n = secp256k1.Point.Fn.ORDER;
  const s = n - BigInt(`0x${good.slice(66, 130)}`);
  const v = good.endsWith('1b') ? '1c' : '1b';
  const malleated = `${good.slice(0, 66)}${s.toString(16).padStart(64, '0')}${v}`;
  rejectsWith('InvalidSignature', () => recoverSigner(digest, malleated));
});

test('omitting a bad loan is rejected even when an authorized issuer signs it', () => {
  // Drop the liquidation (last) or the late loan (middle, renumbered).
  const dropLast = goodRecords.slice(0, 3);
  rejectsWith('IncompleteHistory', () => verifyRepaymentSnapshot(submission(dropLast), context()));
  const dropMiddle = [goodRecords[0], goodRecords[2], goodRecords[3]];
  rejectsWith('SequenceGap', () => verifyRepaymentSnapshot(submission(dropMiddle), context()));
  const renumbered = dropMiddle.map((r, i) => withOutcome(r, { sequence: String(i + 1) }));
  rejectsWith('IncompleteHistory', () =>
    verifyRepaymentSnapshot(submission(renumbered), context()),
  );
});

test('fabricated outcomes are rejected even when an authorized issuer signs them', () => {
  const forged = [...goodRecords];
  forged[1] = withOutcome(goodRecords[1], { outcome: '1', closedAt: '1789999999' });
  rejectsWith('HistoryHeadMismatch', () => verifyRepaymentSnapshot(submission(forged), context()));
});

test('duplicate loans and duplicate source events are rejected', () => {
  const sameLoan = [...goodRecords];
  sameLoan[3] = withOutcome(goodRecords[3], { loanId: goodRecords[0].outcome.loanId });
  rejectsWith('DuplicateRecord', () => verifyRepaymentSnapshot(submission(sameLoan), context()));
  const sameEvent = [...goodRecords];
  sameEvent[3] = {
    ...goodRecords[3],
    transactionHash: goodRecords[0].transactionHash,
    logIndex: goodRecords[0].logIndex,
  };
  rejectsWith('DuplicateRecord', () => verifyRepaymentSnapshot(submission(sameEvent), context()));
});

test('unfinalized and out-of-order events are rejected', () => {
  rejectsWith('UnfinalizedRecord', () =>
    verifyRepaymentSnapshot(submission(goodRecords, { finalizedBlockNumber: '5029' }), context()),
  );
  const disordered = [...goodRecords];
  disordered[1] = { ...goodRecords[1], blockNumber: '4999' };
  rejectsWith('SequenceGap', () => verifyRepaymentSnapshot(submission(disordered), context()));
});

test('snapshots are bound to consumer, source, borrower, token, policy and version', () => {
  const good = submission(goodRecords);
  const cases: [string, ReturnType<typeof submission>, SnapshotContext][] = [
    ['WrongConsumer', good, context({ consumerChainId: '56' })],
    ['WrongConsumer', good, context({ consumerContract: `0x${'cc'.repeat(20)}` })],
    ['UnapprovedSource', good, context({ approvedSources: [] })],
    ['WrongPolicyVersion', good, context({ policyVersion: '2' })],
    ['StaleSnapshot', good, context({ lastSnapshotVersion: 7n })],
    [
      'WrongBorrower',
      submission(goodRecords, { borrowerCommitment: `0x${'b1'.repeat(32)}` }),
      context(),
    ],
    [
      'UnapprovedPrincipalToken',
      submission(goodRecords.map((r) => withOutcome(r, { principalToken: `0x${'a9'.repeat(20)}` }))),
      context(),
    ],
    [
      'UnapprovedSource',
      submission(goodRecords.map((r) => withOutcome(r, { sourceContract: `0x${'1f'.repeat(20)}` }))),
      context(),
    ],
    ['RecordsDigestMismatch', submission(goodRecords, { recordsDigest: `0x${'01'.repeat(32)}` }), context()],
    ['HistoryHeadMismatch', submission(goodRecords, { historyHead: `0x${'01'.repeat(32)}` }), context()],
    ['IncompleteHistory', submission(goodRecords, { recordCount: '5' }), context()],
  ];
  for (const [code, input, ctx] of cases) {
    rejectsWith(code, () => verifyRepaymentSnapshot(input, ctx));
  }
});

test('an unreadable source history fails closed', () => {
  rejectsWith('SourceHistoryUnavailable', () =>
    verifyRepaymentSnapshot(submission(goodRecords), context({ sourceHistory: null })),
  );
});

// ----------------------------------------------------------------- waiver

const STANDARD_FEE = 1_250_000_000_000_000_000n; // 1.25 USDT on 250 USDT
const request = (patch: Partial<WaiverRequest> = {}): WaiverRequest => ({
  result: vectors.result,
  authenticity: 'VERIFIED',
  terms: vectors.terms,
  expected: {
    borrowerCommitment: vectors.result.borrowerCommitment,
    sourceChainId: vectors.result.sourceChainId,
    sourceContract: vectors.result.sourceContract,
    sourceRecordVersion: vectors.result.sourceRecordVersion,
    sourceHistoryHead: vectors.result.sourceHistoryHead,
    policyVersion: vectors.result.policyVersion,
    destinationChainId: vectors.result.destinationChainId,
    destinationVerifier: vectors.result.destinationVerifier,
  },
  now: 1_790_000_000n,
  isNonceUsed: () => false,
  ...patch,
});

test('only a fully matching, authentic, positive result waives the fee', () => {
  const decision = evaluateWaiver(request());
  assert.deepEqual(decision, { waived: true });
  assert.equal(loanProtocolFee(vectors.terms, decision), 0n);
});

const denied: [string, WaiverRequest, string][] = [
  ['no result', request({ result: null }), 'NoResult'],
  ['unavailable attestation', request({ authenticity: 'UNAVAILABLE' }), 'Unauthenticated'],
  ['invalid attestation', request({ authenticity: 'INVALID' }), 'Unauthenticated'],
  ['unknown authenticity value', request({ authenticity: 'yes' as never }), 'Unauthenticated'],
  ['malformed result', request({ result: { eligible: true } }), 'Malformed'],
  ['truthy but non-boolean', request({ result: { ...vectors.result, eligible: 1 } }), 'Malformed'],
  ['not eligible', request({ result: { ...vectors.result, eligible: false } }), 'NotEligible'],
  ['used nonce', request({ isNonceUsed: () => true }), 'NonceUsed'],
  [
    'nonce store failure',
    request({
      isNonceUsed: () => {
        throw new Error('database unavailable');
      },
    }),
    'Malformed',
  ],
  ['expired result', request({ now: BigInt(vectors.result.expiry) + 1n }), 'ResultExpired'],
  [
    'changed principal',
    request({ terms: { ...vectors.terms, principal: '250000000000000000001' } }),
    'WrongLoanTerms',
  ],
  [
    'another borrower address',
    request({ terms: { ...vectors.terms, borrower: `0x${'99'.repeat(20)}` } }),
    'WrongLoanTerms',
  ],
];
for (const [name, input, reason] of denied) {
  test(`waiver denied: ${name}; standard fee still quoted`, () => {
    const decision = evaluateWaiver(input);
    assert.deepEqual(decision, { waived: false, reason });
    assert.equal(loanProtocolFee(vectors.terms, decision), STANDARD_FEE);
  });
}

test('a loan closed after the computation voids the result', () => {
  const base = request();
  const head = nextHistoryHead(goodHead, vectors.records[1].outcomeDigest);
  const decision = evaluateWaiver({
    ...base,
    expected: { ...base.expected, sourceHistoryHead: head },
  });
  assert.deepEqual(decision, { waived: false, reason: 'StaleHistory' });
});

test('mutating any single field of the result denies the waiver', () => {
  for (const key of Object.keys(vectors.result)) {
    if (key === 'nonce' || key === 'expiry') continue; // authenticated by the attestation
    const decision = evaluateWaiver(
      request({ result: { ...vectors.result, [key]: bump(vectors.result[key]) } }),
    );
    assert.equal(decision.waived, false, key);
  }
});
