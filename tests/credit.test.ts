import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  assertOutcomeMatchesTerms,
  assertValidCorrection,
  classifyRecord,
  classifyRepayment,
  CREDIT_POLICY_V2,
  eligibilityResultDigest,
  EMPTY_HISTORY_HEAD,
  encryptedInputsDigest,
  encryptionDomainDigest,
  evaluateWaiver,
  isQualifyingPrincipal,
  keccakUtf8,
  keyAddress,
  loanDisbursementFor,
  loanOutcomeDigest,
  loanTermsHash,
  nextHistoryHead,
  OUTCOME,
  parseLoanOutcome,
  parseLoanTerms,
  parseRepaymentSnapshot,
  recordsDigest,
  recoverSigner,
  repaymentRecordDigest,
  repaymentSnapshotDigest,
  signDigest,
  verifyCreditSubmission,
} from '@zwa/shared';
import type { Hex, SnapshotContext, WaiverRequest } from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';
import { creditOracle } from './reference/credit-oracle.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const vectors = loadVectors('credit-v2.json');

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

test('policy version 2 keeps the agreed thresholds and stays inside 32 bits', () => {
  assert.deepEqual(CREDIT_POLICY_V2, {
    version: 2n,
    minPrincipalWholeTokens: 100n,
    minQualifyingLoans: 3n,
    thresholdNumerator: 4n,
    thresholdDenominator: 5n,
    maxRecords: 1_000_000n,
  });
  assert.ok(CREDIT_POLICY_V2.thresholdDenominator * CREDIT_POLICY_V2.maxRecords < 1n << 32n);
});

for (const { decimals, principal, qualifying } of vectors.principalThresholds) {
  test(`principal ${principal} with ${decimals} decimals qualifies: ${qualifying}`, () => {
    assert.equal(isQualifyingPrincipal(BigInt(principal), decimals), qualifying);
  });
}

// --------------------------------------------------------------- digests

test('every digest matches the vectors', () => {
  let head: Hex = EMPTY_HISTORY_HEAD;
  for (const v of vectors.records) {
    assert.equal(loanOutcomeDigest(v.record.outcome), v.outcomeDigest);
    assert.equal(repaymentRecordDigest(v.record), v.recordDigest);
    head = nextHistoryHead(head, v.outcomeDigest);
    assert.equal(head, v.headAfter);
  }
  assert.equal(encryptionDomainDigest(vectors.encryptionDomain), vectors.encryptionDomainDigest);
  assert.equal(repaymentSnapshotDigest(vectors.snapshot), vectors.snapshotDigest);
  assert.equal(loanTermsHash(vectors.terms), vectors.termsHash);
  assert.equal(loanTermsHash(vectors.flexibleTerms), vectors.flexibleTermsHash);
  assert.equal(eligibilityResultDigest(vectors.result), vectors.resultDigest);
});

for (const [name, cases, digest] of [
  ['terms', vectors.invalidTerms, loanTermsHash],
  ['outcome', vectors.invalidOutcomes, loanOutcomeDigest],
  ['snapshot', vectors.invalidSnapshots, repaymentSnapshotDigest],
  ['result', vectors.invalidResults, eligibilityResultDigest],
] as [string, Loose[], (v: unknown) => Hex][]) {
  test(`every invalid ${name} is rejected with the error Solidity uses`, () => {
    assert.ok(cases.length >= 13);
    for (const c of cases) rejectsWith(c.expectedError, () => digest(c.value));
  });
}

/** A different, still valid value for any field of the flat credit structs. */
function bump(value: unknown, by = 1n): unknown {
  if (typeof value === 'boolean') return !value;
  const text = value as string;
  if (!text.startsWith('0x')) return (BigInt(text) + by).toString();
  return `0x${(BigInt(text) ^ by).toString(16).padStart(text.length - 2, '0')}`;
}

for (const [name, value, digest] of [
  ['encryption domain', vectors.encryptionDomain, encryptionDomainDigest],
  // Shortened so that expiresAt has room to move.
  ['repayment snapshot', { ...vectors.snapshot, expiresAt: '1790000200' }, repaymentSnapshotDigest],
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
  const { record } = vectors.records[3]; // LIQUIDATED, so no field is tied to the deadline
  const base = { ...record, outcome: { ...record.outcome, recordVersion: '2', supersedes: keccakUtf8('x') } };
  const seen = new Set([repaymentRecordDigest(base)]);
  let count = 1;
  for (const key of Object.keys(base)) {
    if (key === 'outcome') continue;
    seen.add(repaymentRecordDigest({ ...base, [key]: bump(base[key]) }));
    count += 1;
  }
  for (const key of Object.keys(base.outcome)) {
    const changed = key === 'outcome' ? OUTCOME.DEFAULT : bump(base.outcome[key]);
    seen.add(repaymentRecordDigest({ ...base, outcome: { ...base.outcome, [key]: changed } }));
    count += 1;
  }
  assert.equal(seen.size, count);
});

// ------------------------------------------------- deadlines and outcomes

test('there are five terminal outcomes, and anything else is refused', () => {
  const { outcome } = vectors.records[3].record;
  assert.deepEqual(OUTCOME, {
    ON_TIME: '1',
    LATE: '2',
    DEFAULT: '3',
    LIQUIDATED: '4',
    REPAID_NO_DEADLINE: '5',
  });
  for (const bad of ['0', '6', '255', '256', 'ON_TIME', 'PARTIAL', 1, null]) {
    rejectsWith('InvalidOutcome', () => parseLoanOutcome({ ...outcome, outcome: bad }));
  }
});

test('deadline boundary: the due second is on time, the next one is late', () => {
  assert.equal(classifyRepayment(1000n, 999n), OUTCOME.ON_TIME);
  assert.equal(classifyRepayment(1000n, 1000n), OUTCOME.ON_TIME);
  assert.equal(classifyRepayment(1000n, 1001n), OUTCOME.LATE);
  assert.equal(classifyRepayment(0n, 1n), OUTCOME.REPAID_NO_DEADLINE);
  assert.equal(classifyRepayment(0n, 1n << 63n), OUTCOME.REPAID_NO_DEADLINE);
});

/** The outcome a loan with these terms produces when repaid at `closedAt`. */
const repaid = (terms: Loose, openedAt: string, closedAt: string): Loose => ({
  ...vectors.records[0].record.outcome,
  sourceContract: terms.lender,
  borrowerCommitment: terms.borrowerCommitment,
  loanTermsHash: loanTermsHash(terms),
  principalToken: terms.loanToken,
  principalDecimals: terms.loanTokenDecimals,
  principal: terms.principal,
  outcome: classifyRepayment(BigInt(terms.dueAt), BigInt(closedAt)),
  deadlineKind: terms.deadlineKind,
  openedAt,
  dueAt: terms.dueAt,
  closedAt,
});

test('a flexible loan can be repaid and recorded, and never counts as on time', () => {
  const flexible = vectors.flexibleTerms;
  const outcome = repaid(flexible, '1790000000', '1890000000');
  assert.equal(outcome.outcome, OUTCOME.REPAID_NO_DEADLINE);
  assertOutcomeMatchesTerms(outcome, flexible);
  for (const claim of [OUTCOME.ON_TIME, OUTCOME.LATE]) {
    rejectsWith('InconsistentOutcome', () => parseLoanOutcome({ ...outcome, outcome: claim }));
  }
  const assets = [{ token: flexible.loanToken, decimals: 18 }];
  assert.deepEqual(classifyRecord(outcome, false, assets), {
    scoreClass: '0',
    reason: 'NO_DEADLINE',
  });
  // It can still default or be liquidated, and that does count.
  const liquidated = { ...outcome, outcome: OUTCOME.LIQUIDATED, evidenceHash: keccakUtf8('e') };
  assertOutcomeMatchesTerms(liquidated, flexible);
  assert.equal(classifyRecord(liquidated, false, assets).scoreClass, '2');
});

test('a deadline cannot be added, moved, removed or relabelled after opening', () => {
  const { terms } = vectors;
  const late = repaid(terms, '1790000000', String(BigInt(terms.dueAt) + 1n));
  assert.equal(late.outcome, OUTCOME.LATE);
  assertOutcomeMatchesTerms(late, terms);
  const later = (BigInt(terms.dueAt) + 86_400n).toString();
  for (const forged of [
    { ...late, dueAt: later, outcome: OUTCOME.ON_TIME },
    { ...late, dueAt: '0', deadlineKind: '0', outcome: OUTCOME.REPAID_NO_DEADLINE },
    { ...late, deadlineKind: '2' },
    // A consistent story about different terms: the stored terms hash gives it away.
    repaid({ ...terms, dueAt: later }, '1790000000', late.closedAt),
    // Facts that only the hash covers, such as another market or collateral.
    { ...late, loanTermsHash: loanTermsHash({ ...terms, marketId: keccakUtf8('m') }) },
    { ...late, loanTermsHash: loanTermsHash({ ...terms, collateralAmount: '1' }) },
    { ...late, principal: '1' },
    { ...late, principalDecimals: '6' },
    { ...late, borrowerCommitment: keccakUtf8('someone else') },
    { ...late, openedAt: (BigInt(terms.offerExpiry) + 1n).toString() },
  ]) {
    parseLoanOutcome(forged); // well formed on its own
    rejectsWith('TermsMismatch', () => assertOutcomeMatchesTerms(forged, terms));
  }
  // Nor can one be added to a flexible loan.
  const flexible = repaid(vectors.flexibleTerms, '1790000000', '1790000500');
  rejectsWith('TermsMismatch', () =>
    assertOutcomeMatchesTerms(
      { ...flexible, deadlineKind: '1', dueAt: '1790000600', outcome: OUTCOME.ON_TIME },
      vectors.flexibleTerms,
    ),
  );
});

test('the deadline is fixed before opening and lies after the last opening second', () => {
  const { terms } = vectors;
  parseLoanTerms({ ...terms, dueAt: (BigInt(terms.offerExpiry) + 1n).toString() });
  rejectsWith('InvalidDeadline', () => parseLoanTerms({ ...terms, dueAt: terms.offerExpiry }));
  parseLoanTerms({ ...terms, deadlineKind: '2' }); // enforced by the market itself
});

test('corrections name what they replace and may change only the outcome', () => {
  const previous = vectors.records[1].record.outcome;
  const next = vectors.records[6].record.outcome;
  assertValidCorrection(previous, next);
  for (const patch of [
    { recordVersion: '3' },
    { supersedes: keccakUtf8('x') },
    { loanId: keccakUtf8('x') },
    { borrowerCommitment: keccakUtf8('x') },
    { principal: '1' },
    { openedAt: '1' },
    { dueAt: (BigInt(next.dueAt) + 1n).toString() },
    { sourceContract: `0x${'1f'.repeat(20)}` },
  ]) {
    rejectsWith('InvalidCorrection', () => assertValidCorrection(previous, { ...next, ...patch }));
  }
  rejectsWith('InvalidCorrection', () => assertValidCorrection(previous, previous));
});

// ----------------------------------------------- the acceptance sequence

// Ephemeral keys, generated per run and never written anywhere.
const issuerKey = secp256k1.utils.randomSecretKey();
const strangerKey = secp256k1.utils.randomSecretKey();
const goodRecords: Loose[] = vectors.records.map((v: Loose) => v.record);
const USDT = goodRecords[0].outcome.principalToken;
const VERSION = BigInt(vectors.snapshot.snapshotVersion);

const headOf = (records: Loose[]): Hex =>
  records.reduce(
    (head: Hex, r) => nextHistoryHead(head, loanOutcomeDigest(r.outcome)),
    EMPTY_HISTORY_HEAD,
  );

const context = (patch: Partial<SnapshotContext> = {}): SnapshotContext => ({
  now: BigInt(vectors.snapshot.issuedAt),
  authorizedIssuers: [keyAddress(issuerKey)],
  consumerChainId: vectors.snapshot.consumerChainId,
  consumerContract: vectors.snapshot.consumerContract,
  approvedSources: [
    { chainId: vectors.snapshot.sourceChainId, contract: vectors.snapshot.sourceContract },
  ],
  approvedAssets: [{ token: USDT, decimals: 18 }],
  borrowerCommitment: vectors.snapshot.borrowerCommitment,
  policyVersion: '2',
  lastAccepted: { snapshotVersion: VERSION - 1n },
  source: { count: 7n, head: vectors.snapshot.historyHead, finalizedBlockNumber: 6000n },
  encryptionDomain: vectors.encryptionDomain,
  validateEncryptedInputs: () => 'VALID',
  ...patch,
});

const inputsFor = (records: Loose[]): Hex[] =>
  records.map((_, i) => keccakUtf8(`zwa-fixture-opaque-input-identifier-${i}`));

/** Build a submission that is internally consistent for `records`, then sign it. */
function submission(records: Loose[] = goodRecords, patch: Loose = {}, key = issuerKey): Loose {
  const encryptedInputs = inputsFor(records);
  const snapshot = {
    ...vectors.snapshot,
    issuer: keyAddress(key),
    recordCount: String(records.length),
    historyHead: headOf(records),
    recordsDigest: recordsDigest(records),
    encryptedInputCount: String(records.length),
    encryptedInputsDigest: encryptedInputsDigest(encryptedInputs),
    ...patch,
  };
  return {
    snapshot,
    records,
    encryptedInputs,
    encryptionDomain: vectors.encryptionDomain,
    signature: signDigest(repaymentSnapshotDigest(snapshot), key),
  };
}
const rejects = (code: string, input: Loose, ctx: SnapshotContext = context()) =>
  rejectsWith(code, () => verifyCreditSubmission(input, ctx));
const withOutcome = (r: Loose, patch: Loose) => ({ ...r, outcome: { ...r.outcome, ...patch } });

test('accepts an authentic submission and pairs each record with its ciphertext', () => {
  const input = submission();
  const accepted = verifyCreditSubmission(input, context());
  assert.equal(accepted.attestationDigest, repaymentSnapshotDigest(input.snapshot));
  assert.deepEqual(
    accepted.records.map((r) => [r.classification.scoreClass, r.classification.reason]),
    vectors.records.map((v: Loose) => [v.scoreClass, v.reason]),
  );
  assert.deepEqual(accepted.records.map((r) => r.encryptedInput), input.encryptedInputs);
  // Nothing in the result decides eligibility.
  assert.deepEqual(Object.keys(accepted), ['attestationDigest', 'snapshot', 'records']);
});

test('H1: a valid signed snapshot with substituted encrypted values is rejected', () => {
  const input = submission();
  const [a, b, ...rest] = input.encryptedInputs;
  for (const encryptedInputs of [
    [keccakUtf8('ciphertext of a better outcome'), b, ...rest],
    [b, a, ...rest], // moved onto other records
    [a, b, ...rest.slice(1)],
    [a, b, ...rest, keccakUtf8('one more')],
    [],
  ]) {
    rejects('EncryptedInputMismatch', { ...input, encryptedInputs });
  }
  for (const encryptedInputs of [[a, a, ...rest], [EMPTY_HISTORY_HEAD, b, ...rest], null, ['0x01']]) {
    rejects('MalformedEncryptedInputs', { ...input, encryptedInputs });
  }
});

test('H1: the issuer must sign for exactly one ciphertext per record', () => {
  const six = inputsFor(goodRecords).slice(0, 6);
  const patch = { encryptedInputCount: '6', encryptedInputsDigest: encryptedInputsDigest(six) };
  rejects('EncryptedInputMismatch', { ...submission(goodRecords, patch), encryptedInputs: six });
  // One ciphertext missing, although the signed count says seven.
  const short = submission(goodRecords, { encryptedInputsDigest: encryptedInputsDigest(six) });
  rejects('EncryptedInputMismatch', { ...short, encryptedInputs: six });
  // The count and the digest must agree with each other too.
  rejects('EncryptedInputMismatch', submission(goodRecords, { encryptedInputCount: '6' }));
});

test('H1: a different borrower is rejected', () => {
  const other = keccakUtf8('another borrower');
  rejects('WrongBorrower', submission(), context({ borrowerCommitment: other }));
  // The issuer relabels one borrower's records as another's.
  rejects(
    'WrongBorrower',
    submission(goodRecords, { borrowerCommitment: other }),
    context({ borrowerCommitment: other }),
  );
});

test('H1: a different source contract or chain is rejected', () => {
  const contract: Hex = `0x${'1f'.repeat(20)}`;
  rejects('UnapprovedSource', submission(goodRecords, { sourceContract: contract }));
  rejects('UnapprovedSource', submission(goodRecords, { sourceChainId: '56' }));
  rejects('UnapprovedSource', submission(), context({ approvedSources: [] }));
  // Records from another contract inside a snapshot for the approved one.
  rejects(
    'UnapprovedSource',
    submission(goodRecords.map((r) => (r.outcome.recordVersion === '1' ? withOutcome(r, { sourceContract: contract }) : r))),
  );
});

test('H1: stale and replayed attestations are rejected', () => {
  const input = submission();
  rejects('ReplayedAttestation', input, context({ lastAccepted: { snapshotVersion: VERSION } }));
  rejects('StaleSnapshot', input, context({ lastAccepted: { snapshotVersion: VERSION + 1n } }));
  verifyCreditSubmission(input, context({ lastAccepted: null }));
  // A loan closed after the snapshot was taken.
  const next = nextHistoryHead(vectors.snapshot.historyHead, keccakUtf8('new outcome'));
  rejects(
    'IncompleteHistory',
    input,
    context({ source: { count: 8n, head: next, finalizedBlockNumber: 6100n } }),
  );
});

test('H1: attestations have a bounded validity window', () => {
  const input = submission();
  const { issuedAt, expiresAt } = input.snapshot;
  verifyCreditSubmission(input, context({ now: BigInt(expiresAt) }));
  rejects('AttestationExpired', input, context({ now: BigInt(expiresAt) + 1n }));
  rejects('AttestationNotYetValid', input, context({ now: BigInt(issuedAt) - 1n }));
  rejectsWith('InvalidExpiry', () =>
    parseRepaymentSnapshot({ ...input.snapshot, expiresAt: (BigInt(issuedAt) + 86_401n).toString() }),
  );
});

test('H1: an invalid issuer is rejected before anything else is looked at', () => {
  // Every later check would fail as well.
  const wrecked = { records: null, encryptedInputs: null, encryptionDomain: null };
  const ctx = context({ source: null, approvedSources: [] });
  rejects('UnauthorizedIssuer', { ...submission(goodRecords, {}, strangerKey), ...wrecked }, ctx);
  // Claiming the real issuer's address without its key.
  rejects(
    'WrongIssuer',
    { ...submission(goodRecords, { issuer: keyAddress(issuerKey) }, strangerKey), ...wrecked },
    ctx,
  );
  rejects('UnauthorizedIssuer', submission(), context({ authorizedIssuers: [] })); // removed issuer
});

test('altering a signed snapshot or its signature is rejected', () => {
  const s = submission();
  for (const [key, value] of Object.entries(s.snapshot as Record<string, string>)) {
    if (key === 'issuer' || key === 'expiresAt') continue;
    const changed = { ...s.snapshot, [key]: bump(value) };
    rejects('WrongIssuer', { ...s, snapshot: changed });
  }
  for (const signature of ['0x', `${s.signature.slice(0, -2)}1d`, null, `0x${'00'.repeat(65)}`]) {
    rejects('InvalidSignature', { ...s, signature });
  }
});

test('high-s signatures are rejected', () => {
  const digest = vectors.snapshotDigest as Hex;
  const good = signDigest(digest, issuerKey);
  assert.equal(recoverSigner(digest, good), keyAddress(issuerKey));
  const n = secp256k1.Point.Fn.ORDER;
  const s = n - BigInt(`0x${good.slice(66, 130)}`);
  const v = good.endsWith('1b') ? '1c' : '1b';
  const malleated = `${good.slice(0, 66)}${s.toString(16).padStart(64, '0')}${v}`;
  rejectsWith('InvalidSignature', () => recoverSigner(digest, malleated));
});

test('H1: an incorrect history commitment is rejected', () => {
  const wrong = keccakUtf8('another history');
  rejects('HistoryHeadMismatch', submission(goodRecords, { historyHead: wrong }));
  rejects(
    'HistoryHeadMismatch',
    submission(),
    context({ source: { count: 7n, head: wrong, finalizedBlockNumber: 6000n } }),
  );
  rejects('RecordsDigestMismatch', submission(goodRecords, { recordsDigest: wrong }));
  rejects('IncompleteHistory', submission(goodRecords, { recordCount: '8' }));
});

test('H1: an incorrect encryption domain is rejected', () => {
  for (const key of Object.keys(vectors.encryptionDomain)) {
    const changed = { ...vectors.encryptionDomain, [key]: bump(vectors.encryptionDomain[key]) };
    // Submitted domain differs from the attested one.
    rejects('WrongEncryptionDomain', { ...submission(), encryptionDomain: changed });
    // Attested and submitted agree, but this consumer is configured differently.
    const attested = submission(goodRecords, { encryptionDomain: encryptionDomainDigest(changed) });
    rejects('WrongEncryptionDomain', { ...attested, encryptionDomain: changed });
    if (key !== 'hostChainId' && key !== 'consumerContract') continue;
    // Configured the same wrong way on every side: inputs for another contract or chain.
    rejects(
      'WrongEncryptionDomain',
      { ...attested, encryptionDomain: changed },
      context({ encryptionDomain: changed }),
    );
  }
});

test('attestations are bound to consumer and policy version', () => {
  rejects('WrongConsumer', submission(), context({ consumerChainId: '56' }));
  rejects('WrongConsumer', submission(), context({ consumerContract: `0x${'cc'.repeat(20)}` }));
  rejects('WrongPolicyVersion', submission(), context({ policyVersion: '3' }));
  const mixed = [...goodRecords.slice(0, 6), { ...goodRecords[6], policyVersion: '1' }];
  rejects('WrongPolicyVersion', submission(mixed));
});

test('only a clear VALID from the FHE runtime is enough', () => {
  for (const [answer, code] of [
    ['INVALID', 'EncryptedInputInvalid'],
    ['UNAVAILABLE', 'EncryptedInputUnavailable'],
    [undefined, 'EncryptedInputInvalid'],
    [true, 'EncryptedInputInvalid'],
  ] as const) {
    rejects(code, submission(), context({ validateEncryptedInputs: () => answer as never }));
  }
  let seen: readonly Hex[] = [];
  const input = submission();
  verifyCreditSubmission(
    input,
    context({ validateEncryptedInputs: (ids) => ((seen = ids), 'VALID') }),
  );
  assert.deepEqual(seen, input.encryptedInputs);
});

test('the runtime is not asked about inputs that are not authenticated', () => {
  let asked = 0;
  const ctx = context({ validateEncryptedInputs: () => ((asked += 1), 'VALID') });
  rejects('EncryptedInputMismatch', { ...submission(), encryptedInputs: inputsFor([1]) }, ctx);
  rejects('UnauthorizedIssuer', submission(goodRecords, {}, strangerKey), ctx);
  assert.equal(asked, 0);
});

test('omitting a bad loan is rejected even when an authorized issuer signs it', () => {
  rejects('IncompleteHistory', submission(goodRecords.slice(0, 3)));
  const dropMiddle = [goodRecords[0], goodRecords[2], goodRecords[3]];
  rejects('SequenceGap', submission(dropMiddle));
  const renumbered = dropMiddle.map((r, i) => withOutcome(r, { sequence: String(i + 1) }));
  rejects('IncompleteHistory', submission(renumbered));
});

test('fabricated outcomes are rejected even when an authorized issuer signs them', () => {
  const forged = goodRecords.slice(0, 6);
  forged[1] = withOutcome(goodRecords[1], { outcome: '1', closedAt: goodRecords[1].outcome.dueAt });
  const source = { count: 6n, head: vectors.records[5].headAfter, finalizedBlockNumber: 6000n };
  rejects('HistoryHeadMismatch', submission(forged), context({ source }));
});

test('duplicate loans and duplicate source events are rejected', () => {
  const sameLoan = [...goodRecords];
  sameLoan[3] = withOutcome(goodRecords[3], { loanId: goodRecords[0].outcome.loanId });
  rejects('DuplicateRecord', submission(sameLoan));
  const sameEvent = [...goodRecords];
  sameEvent[3] = {
    ...goodRecords[3],
    transactionHash: goodRecords[0].transactionHash,
    logIndex: goodRecords[0].logIndex,
  };
  rejects('DuplicateRecord', submission(sameEvent));
});

test('a correction must follow the record it replaces, and only the latest version', () => {
  const orphan = [...goodRecords];
  orphan[6] = withOutcome(goodRecords[6], { loanId: keccakUtf8('unknown loan') });
  rejects('InvalidCorrection', submission(orphan));
  // A second correction of the same, already replaced version.
  const fork = [
    ...goodRecords,
    {
      ...goodRecords[6],
      blockNumber: '5100',
      transactionHash: keccakUtf8('t'),
      outcome: { ...goodRecords[6].outcome, sequence: '8', closedAt: '1789999990' },
    },
  ];
  rejects('InvalidCorrection', submission(fork));
});

test('unfinalized and out-of-order events are rejected', () => {
  rejects('UnfinalizedRecord', submission(goodRecords, { finalizedBlockNumber: '5059' }));
  const exact = submission(goodRecords, { finalizedBlockNumber: '5060' }); // last record's block
  verifyCreditSubmission(exact, context());
  const disordered = [...goodRecords];
  disordered[1] = { ...goodRecords[1], blockNumber: '4999' };
  rejects('SequenceGap', submission(disordered));
});

test('L1: the issuer cannot claim a finalized block the source chain has not reached', () => {
  const source = { count: 7n, head: vectors.snapshot.historyHead, finalizedBlockNumber: 5999n };
  rejects('UnfinalizedSnapshot', submission(), context({ source }));
  verifyCreditSubmission(
    submission(),
    context({ source: { ...source, finalizedBlockNumber: 6000n } }),
  );
});

test('M8: after a reorganization the old attestation no longer matches', () => {
  // The last event disappeared: same contract, shorter history.
  const source = { count: 6n, head: vectors.records[5].headAfter, finalizedBlockNumber: 6100n };
  rejects('IncompleteHistory', submission(), context({ source }));
});

test('an unreadable source history fails closed', () => {
  rejects('SourceHistoryUnavailable', submission(), context({ source: null }));
});

test('an oversized history is refused before it is processed', () => {
  const input = submission();
  const huge = { length: 1_000_001 };
  rejects('MalformedRecord', { ...input, records: huge });
  rejects('TooManyRecords', { ...input, records: new Array(1_000_001) });
});

// -------------------------------------------------- what counts, and what not

test('M9: a loan in another asset stays in the history without stopping the check', () => {
  const accepted = verifyCreditSubmission(submission(), context());
  const other = accepted.records[5];
  assert.notEqual(other?.record.outcome.principalToken, USDT);
  assert.deepEqual(other?.classification, { scoreClass: '0', reason: 'UNSUPPORTED_ASSET' });
  // Approving no asset at all scores nothing and still accepts the history.
  const none = verifyCreditSubmission(submission(), context({ approvedAssets: [] }));
  assert.ok(none.records.every((r) => r.classification.scoreClass === '0'));
});

test('every approved, large enough default and liquidation counts against the borrower', () => {
  const assets = [{ token: USDT, decimals: 18 }];
  const base = goodRecords[3].outcome;
  for (const outcome of [OUTCOME.DEFAULT, OUTCOME.LIQUIDATED]) {
    for (const patch of [{}, { deadlineKind: '0', dueAt: '0' }, { principal: (100n * 10n ** 18n).toString() }]) {
      const o = parseLoanOutcome({ ...base, ...patch, outcome });
      assert.deepEqual(classifyRecord(o, false, assets), { scoreClass: '2', reason: 'COUNTED' });
    }
  }
  const late = parseLoanOutcome(goodRecords[1].outcome);
  assert.equal(classifyRecord(late, false, assets).scoreClass, '2');
});

test('a wrong decimals claim can hurt the borrower but never help', () => {
  const assets = [{ token: USDT, decimals: 18 }];
  const good = parseLoanOutcome({ ...goodRecords[0].outcome, principalDecimals: '6' });
  const bad = parseLoanOutcome({ ...goodRecords[3].outcome, principalDecimals: '6' });
  assert.deepEqual(classifyRecord(good, false, assets), { scoreClass: '0', reason: 'DECIMALS_MISMATCH' });
  assert.deepEqual(classifyRecord(bad, false, assets), { scoreClass: '2', reason: 'DECIMALS_MISMATCH' });
});

test('an outcome is never excluded because it is bad', () => {
  const assets = [{ token: USDT, decimals: 18 }];
  for (const { record } of vectors.records as Loose[]) {
    if (record.outcome.deadlineKind === '0') continue;
    const asOnTime = {
      ...record.outcome,
      outcome: '1',
      closedAt: record.outcome.dueAt,
      evidenceHash: EMPTY_HISTORY_HEAD,
    };
    const excluded = (o: Loose) =>
      classifyRecord(parseLoanOutcome(o), false, assets).scoreClass === '0';
    assert.equal(excluded(record.outcome), excluded(asOnTime));
  }
});

// ----------------------------------------------------------------- waiver

const request = (patch: Partial<WaiverRequest> = {}): WaiverRequest => ({
  result: vectors.result,
  authenticity: 'VERIFIED',
  terms: vectors.terms,
  expected: {
    borrowerCommitment: vectors.result.borrowerCommitment,
    borrowerActive: true,
    sourceChainId: vectors.result.sourceChainId,
    sourceContract: vectors.result.sourceContract,
    snapshotVersion: vectors.result.snapshotVersion,
    attestationDigest: vectors.result.attestationDigest,
    sourceHistoryHead: vectors.result.sourceHistoryHead,
    policyVersion: vectors.result.policyVersion,
    destinationChainId: vectors.result.destinationChainId,
    destinationVerifier: vectors.result.destinationVerifier,
  },
  now: 1_790_000_000n,
  isNonceUsed: () => false,
  ...patch,
});
const E18 = 10n ** 18n;
const STANDARD = {
  principalOwed: 250n * E18,
  protocolFee: 1_250_000_000_000_000_000n,
  netDisbursement: 248_750_000_000_000_000_000n,
};
const expecting = (patch: Partial<WaiverRequest['expected']>) =>
  request({ expected: { ...request().expected, ...patch } });

test('only a fully matching, authentic, positive result waives the fee, and only the fee', () => {
  const decision = evaluateWaiver(request());
  assert.deepEqual(decision, { waived: true });
  assert.deepEqual(loanDisbursementFor(vectors.terms, decision), {
    principalOwed: 250n * E18,
    protocolFee: 0n,
    netDisbursement: 250n * E18,
  });
});

const other = keccakUtf8('other');
/** Terms and a result that match each other, on a chain where nothing consumes them. */
const onChain56 = { ...vectors.terms, chainId: '56' };
const expiringOffer = { ...vectors.terms, offerExpiry: '1789999999' };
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
    'expired offer',
    request({
      terms: expiringOffer,
      result: { ...vectors.result, loanTermsHash: loanTermsHash(expiringOffer) },
    }),
    'OfferExpired',
  ],
  [
    'L5: loan on another chain than the result',
    request({
      terms: onChain56,
      result: { ...vectors.result, loanTermsHash: loanTermsHash(onChain56) },
    }),
    'WrongDestination',
  ],
  ['another registered borrower', expecting({ borrowerCommitment: other }), 'WrongBorrower'],
  [
    'terms made for an unenrolled borrower',
    request({ terms: { ...vectors.terms, borrowerCommitment: EMPTY_HISTORY_HEAD } }),
    'WrongBorrower',
  ],
  ['suspended borrower', expecting({ borrowerActive: false }), 'BorrowerInactive'],
  ['unknown borrower status', expecting({ borrowerActive: undefined as never }), 'BorrowerInactive'],
  ['newer attestation accepted since', expecting({ snapshotVersion: '8' }), 'StaleSnapshot'],
  ['computed on other ciphertexts', expecting({ attestationDigest: other }), 'WrongAttestation'],
  ['loan closed since', expecting({ sourceHistoryHead: other }), 'StaleHistory'],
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
  test(`waiver denied: ${name}; the standard loan is still quoted`, () => {
    const decision = evaluateWaiver(input);
    assert.deepEqual(decision, { waived: false, reason });
    assert.deepEqual(loanDisbursementFor(vectors.terms, decision), STANDARD);
  });
}

test('expiry boundaries are inclusive', () => {
  const last = BigInt(vectors.result.expiry);
  assert.equal(last, BigInt(vectors.terms.offerExpiry));
  assert.equal(evaluateWaiver(request({ now: last })).waived, true);
});

test('mutating any single field of the result denies the waiver', () => {
  for (const key of Object.keys(vectors.result)) {
    if (key === 'nonce' || key === 'expiry') continue; // covered by the attestation itself
    const result = { ...vectors.result, [key]: bump(vectors.result[key]) };
    assert.equal(evaluateWaiver(request({ result })).waived, false, key);
  }
});

test('changing any loan term voids a result made for the original terms', () => {
  for (const key of Object.keys(vectors.terms)) {
    const terms = { ...vectors.terms, [key]: bump(vectors.terms[key]) };
    assert.equal(evaluateWaiver(request({ terms })).waived, false, key);
  }
});
