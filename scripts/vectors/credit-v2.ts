/**
 * Credit vectors, version 2. PROVISIONAL.
 *
 * The encrypted-input identifiers are hashes of labels. They are NOT ciphertexts
 * and no FHE library produced them.
 */
import {
  eligibilityResultDigest,
  ELIGIBILITY_RESULT_V2,
  EMPTY_HISTORY_HEAD,
  encryptedInputsDigest,
  ENCRYPTION_DOMAIN_V2,
  encryptionDomainDigest,
  HISTORY_HEAD_V2_TYPEHASH,
  INPUT_LAYOUT_PROVISIONAL,
  keccakUtf8,
  LOAN_OUTCOME_V2,
  LOAN_TERMS_V2,
  loanOutcomeDigest,
  loanTermsHash,
  nextHistoryHead,
  recordsDigest,
  REPAYMENT_RECORD_V2_TYPEHASH,
  REPAYMENT_SNAPSHOT_V2,
  repaymentRecordDigest,
  repaymentSnapshotDigest,
  ZwaError,
} from '@zwa/shared';
import type { Hex } from '@zwa/shared';

const address = (byte: string): Hex => `0x${byte.repeat(20)}`;
const bytes32 = (byte: string): Hex => `0x${byte.repeat(32)}`;
const id = (label: string) => keccakUtf8(`zwa-fixture-${label}`);
const ZERO = EMPTY_HISTORY_HEAD;
const ZERO_ADDRESS = address('00');
const E18 = 10n ** 18n;
const USDT = address('a1');
const LENDER = address('1e');
const BORROWER = bytes32('b0');
const OVER_128 = (1n << 128n).toString();
const OVER_64 = (1n << 64n).toString();

// ------------------------------------------------------------- loan terms

const terms = {
  chainId: '97',
  lender: LENDER,
  offerId: id('offer'),
  marketId: id('market'),
  borrower: address('c3'),
  borrowerCommitment: BORROWER,
  collateralToken: address('b2'),
  collateralAmount: (2n * E18).toString(),
  loanToken: USDT,
  loanTokenDecimals: '18',
  principal: (250n * E18).toString(),
  protocolFeeBps: '50',
  deadlineKind: '1',
  dueAt: '1795000000',
  offerExpiry: '1790003600',
};
const flexibleTerms = { ...terms, offerId: id('offer-flexible'), deadlineKind: '0', dueAt: '0' };

// ---------------------------------------------------------------- history

const OPENED = 1_780_000_000;
const DUE = 1_790_000_000;
const outcome = (sequence: number, label: string, patch: object) => ({
  sourceChainId: '97',
  sourceContract: LENDER,
  loanId: id(`loan-${label}`),
  borrowerCommitment: BORROWER,
  loanTermsHash: id(`terms-${label}`),
  principalToken: USDT,
  principalDecimals: '18',
  principal: (100n * E18).toString(),
  outcome: '1',
  deadlineKind: '1',
  openedAt: String(OPENED + sequence),
  dueAt: String(DUE),
  closedAt: String(DUE - 1),
  evidenceHash: ZERO,
  sequence: String(sequence),
  recordVersion: '1',
  supersedes: ZERO,
  ...patch,
});
const late = outcome(2, 'b', { outcome: '2', closedAt: String(DUE + 1), principal: (250n * E18).toString() });
const outcomes = [
  outcome(1, 'a', {}),
  late,
  outcome(3, 'c', { outcome: '3', principal: (100n * E18 - 1n).toString(), evidenceHash: id('evidence-c') }),
  outcome(4, 'd', { outcome: '4', principal: (400n * E18).toString(), evidenceHash: id('evidence-d') }),
  outcome(5, 'e', { outcome: '5', deadlineKind: '0', dueAt: '0', closedAt: String(DUE + 500) }),
  outcome(6, 'f', { principalToken: address('a9'), principalDecimals: '6', principal: '500000000' }),
  // A correction of record 2: the loan had in fact been repaid in time.
  {
    ...late,
    outcome: '1',
    closedAt: String(DUE - 5),
    sequence: '7',
    recordVersion: '2',
    supersedes: loanOutcomeDigest(late),
  },
];
/** Hand-written: how policy version 2 treats each record. */
const expectedClasses = [
  ['1', 'COUNTED'],
  ['0', 'SUPERSEDED'],
  ['0', 'BELOW_MINIMUM'],
  ['2', 'COUNTED'],
  ['0', 'NO_DEADLINE'],
  ['0', 'UNSUPPORTED_ASSET'],
  ['1', 'COUNTED'],
];
const records = outcomes.map((o, i) => ({
  outcome: o,
  blockNumber: String(5000 + i * 10),
  blockHash: id(`block-${i}`),
  transactionHash: id(`not-a-real-transaction-${i}`),
  logIndex: String(i),
  policyVersion: '2',
}));
let head = EMPTY_HISTORY_HEAD;
const recordVectors = records.map((record, i) => {
  const outcomeDigest = loanOutcomeDigest(record.outcome);
  head = nextHistoryHead(head, outcomeDigest);
  return {
    record,
    outcomeDigest,
    recordDigest: repaymentRecordDigest(record),
    headAfter: head,
    scoreClass: expectedClasses[i]?.[0],
    reason: expectedClasses[i]?.[1],
  };
});

// ------------------------------------------------------------ attestation

const encryptionDomain = {
  scheme: id('encryption-scheme'),
  hostChainId: '97',
  consumerContract: address('c0'),
  inputSubmitter: address('5b'),
  networkContext: id('fhe-network-key'),
  inputLayout: INPUT_LAYOUT_PROVISIONAL,
};
const encryptedInputs = records.map((_, i) => id(`opaque-input-identifier-${i}`));
const snapshot = {
  consumerChainId: '97',
  consumerContract: address('c0'),
  sourceChainId: '97',
  sourceContract: LENDER,
  borrowerCommitment: BORROWER,
  snapshotVersion: '7',
  policyVersion: '2',
  recordCount: String(records.length),
  historyHead: head,
  recordsDigest: recordsDigest(records),
  finalizedBlockNumber: '6000',
  finalizedBlockHash: id('finalized-block'),
  issuer: address('15'),
  encryptionDomain: encryptionDomainDigest(encryptionDomain),
  encryptedInputCount: String(encryptedInputs.length),
  encryptedInputsDigest: encryptedInputsDigest(encryptedInputs),
  issuedAt: '1790000100',
  expiresAt: '1790086500',
};
const result = {
  borrowerCommitment: BORROWER,
  offerId: terms.offerId,
  loanTermsHash: loanTermsHash(terms),
  sourceChainId: '97',
  sourceContract: LENDER,
  snapshotVersion: snapshot.snapshotVersion,
  attestationDigest: repaymentSnapshotDigest(snapshot),
  sourceHistoryHead: snapshot.historyHead,
  policyVersion: '2',
  destinationChainId: '97',
  destinationVerifier: address('e5'),
  nonce: bytes32('77'),
  expiry: '1790003600',
  eligible: true,
};

// -------------------------------------------- rejections, typed in by hand

/** solidity: false when the ABI type itself cannot represent the value. */
const invalid = <T extends object>(base: T, cases: [string, Partial<Record<keyof T, string>>, string, boolean?][]) =>
  cases.map(([name, patch, expectedError, solidity = true]) => ({
    name,
    solidity,
    expectedError,
    value: { ...base, ...patch },
  }));

const invalidTerms = invalid(terms, [
  ['zero chain', { chainId: '0' }, 'InvalidChainId'],
  ['zero lender', { lender: ZERO_ADDRESS }, 'InvalidLender'],
  ['zero offer', { offerId: ZERO }, 'InvalidOfferId'],
  ['zero market', { marketId: ZERO }, 'InvalidMarketId'],
  ['zero borrower', { borrower: ZERO_ADDRESS }, 'InvalidBorrower'],
  ['zero collateral token', { collateralToken: ZERO_ADDRESS }, 'InvalidToken'],
  ['zero collateral', { collateralAmount: '0' }, 'InvalidCollateral'],
  ['collateral 2^128', { collateralAmount: OVER_128 }, 'InvalidCollateral'],
  ['zero loan token', { loanToken: ZERO_ADDRESS }, 'InvalidToken'],
  ['same tokens', { loanToken: terms.collateralToken }, 'IdenticalTokens'],
  ['31 decimals', { loanTokenDecimals: '31' }, 'InvalidDecimals'],
  ['zero principal', { principal: '0' }, 'InvalidPrincipal'],
  ['principal 2^128', { principal: OVER_128 }, 'InvalidPrincipal'],
  ['fee above 100%', { protocolFeeBps: '10001' }, 'InvalidFeeBps'],
  ['unknown deadline kind', { deadlineKind: '3' }, 'InvalidDeadline'],
  ['deadline without a kind', { deadlineKind: '0' }, 'InvalidDeadline'],
  ['kind without a deadline', { dueAt: '0' }, 'InvalidDeadline'],
  ['deadline at offer expiry', { dueAt: terms.offerExpiry }, 'InvalidDeadline'],
  ['zero offer expiry', { offerExpiry: '0' }, 'InvalidExpiry'],
  ['deadline 2^64', { dueAt: OVER_64 }, 'InvalidDeadline', false],
]);

const onTime = outcomes[0] as (typeof outcomes)[number];
const liquidated = outcomes[3] as (typeof outcomes)[number];
const flexible = outcomes[4] as (typeof outcomes)[number];
const invalidOutcomes = [
  ...invalid(onTime, [
    ['zero source chain', { sourceChainId: '0' }, 'InvalidSource'],
    ['zero source contract', { sourceContract: ZERO_ADDRESS }, 'InvalidSource'],
    ['zero loan', { loanId: ZERO }, 'InvalidLoanId'],
    ['zero borrower', { borrowerCommitment: ZERO }, 'InvalidBorrower'],
    ['zero terms', { loanTermsHash: ZERO }, 'InvalidLoanTermsHash'],
    ['zero token', { principalToken: ZERO_ADDRESS }, 'InvalidPrincipalToken'],
    ['31 decimals', { principalDecimals: '31' }, 'InvalidDecimals'],
    ['zero principal', { principal: '0' }, 'InvalidPrincipal'],
    ['principal 2^128', { principal: OVER_128 }, 'InvalidPrincipal'],
    ['principal 2^200', { principal: (1n << 200n).toString() }, 'InvalidPrincipal'],
    ['outcome 0', { outcome: '0' }, 'InvalidOutcome'],
    ['outcome 6', { outcome: '6' }, 'InvalidOutcome'],
    ['outcome 255', { outcome: '255' }, 'InvalidOutcome'],
    ['unknown deadline kind', { deadlineKind: '3' }, 'InvalidDeadline'],
    ['zero opening', { openedAt: '0' }, 'InvalidOpenedAt'],
    ['deadline at opening', { openedAt: String(DUE) }, 'InvalidDeadline'],
    ['closed before opening', { closedAt: String(OPENED) }, 'InvalidClosedAt'],
    ['zero closing', { closedAt: '0' }, 'InvalidClosedAt'],
    ['on time but closed late', { closedAt: String(DUE + 1) }, 'InconsistentOutcome'],
    ['late but closed at the deadline', { outcome: '2', closedAt: String(DUE) }, 'InconsistentOutcome'],
    ['no-deadline outcome on a deadline loan', { outcome: '5' }, 'InconsistentOutcome'],
    ['deadline removed, kept on time', { deadlineKind: '0', dueAt: '0' }, 'InconsistentOutcome'],
    ['evidence on a repayment', { evidenceHash: id('x') }, 'InvalidEvidence'],
    ['zero sequence', { sequence: '0' }, 'InvalidSequence'],
    ['zero version', { recordVersion: '0' }, 'InvalidRecordVersion'],
    ['first version supersedes something', { supersedes: id('x') }, 'InvalidRecordVersion'],
    ['second version supersedes nothing', { recordVersion: '2' }, 'InvalidRecordVersion'],
    ['closing 2^64', { closedAt: OVER_64 }, 'InvalidClosedAt', false],
  ]),
  ...invalid(liquidated, [
    ['liquidation without evidence', { evidenceHash: ZERO }, 'InvalidEvidence'],
    ['default without evidence', { outcome: '3', evidenceHash: ZERO }, 'InvalidEvidence'],
  ]),
  ...invalid(flexible, [
    ['flexible loan called on time', { outcome: '1' }, 'InconsistentOutcome'],
    ['flexible loan called late', { outcome: '2' }, 'InconsistentOutcome'],
    ['kind without a deadline', { deadlineKind: '2' }, 'InvalidDeadline'],
  ]),
];

const invalidSnapshots = invalid(snapshot, [
  ['zero consumer chain', { consumerChainId: '0' }, 'InvalidConsumer'],
  ['zero consumer', { consumerContract: ZERO_ADDRESS }, 'InvalidConsumer'],
  ['zero source chain', { sourceChainId: '0' }, 'InvalidSource'],
  ['zero source', { sourceContract: ZERO_ADDRESS }, 'InvalidSource'],
  ['zero borrower', { borrowerCommitment: ZERO }, 'InvalidBorrower'],
  ['zero version', { snapshotVersion: '0' }, 'InvalidSnapshotVersion'],
  ['zero policy', { policyVersion: '0' }, 'InvalidPolicyVersion'],
  ['records without a head', { historyHead: ZERO }, 'InvalidHistoryHead'],
  ['head without records', { recordCount: '0' }, 'InvalidHistoryHead'],
  ['zero records digest', { recordsDigest: ZERO }, 'InvalidRecordsDigest'],
  ['zero block', { finalizedBlockNumber: '0' }, 'InvalidSourceEvent'],
  ['zero block hash', { finalizedBlockHash: ZERO }, 'InvalidSourceEvent'],
  ['zero issuer', { issuer: ZERO_ADDRESS }, 'InvalidIssuer'],
  ['zero encryption domain', { encryptionDomain: ZERO }, 'InvalidEncryptionDomain'],
  ['zero inputs digest', { encryptedInputsDigest: ZERO }, 'InvalidEncryptedInputs'],
  ['zero issue time', { issuedAt: '0' }, 'InvalidIssuedAt'],
  ['zero expiry', { expiresAt: '0' }, 'InvalidExpiry'],
  ['expires when issued', { expiresAt: snapshot.issuedAt }, 'InvalidExpiry'],
  ['valid for a day and a second', { expiresAt: '1790086501' }, 'InvalidExpiry'],
]);

const invalidResults = invalid(result as unknown as Record<keyof typeof result, string>, [
  ['zero borrower', { borrowerCommitment: ZERO }, 'InvalidBorrower'],
  ['zero offer', { offerId: ZERO }, 'InvalidOfferId'],
  ['zero terms', { loanTermsHash: ZERO }, 'InvalidLoanTermsHash'],
  ['zero source chain', { sourceChainId: '0' }, 'InvalidSource'],
  ['zero source', { sourceContract: ZERO_ADDRESS }, 'InvalidSource'],
  ['zero version', { snapshotVersion: '0' }, 'InvalidSnapshotVersion'],
  ['zero attestation', { attestationDigest: ZERO }, 'InvalidAttestation'],
  ['zero head', { sourceHistoryHead: ZERO }, 'InvalidHistoryHead'],
  ['zero policy', { policyVersion: '0' }, 'InvalidPolicyVersion'],
  ['zero destination chain', { destinationChainId: '0' }, 'InvalidChainId'],
  ['zero verifier', { destinationVerifier: ZERO_ADDRESS }, 'InvalidVerifier'],
  ['zero nonce', { nonce: ZERO }, 'InvalidNonce'],
  ['zero expiry', { expiry: '0' }, 'InvalidExpiry'],
]);

// -------------------------------------------------- acceptance-rule parity

/**
 * Every combination of the coupled outcome fields around their boundaries.
 * TypeScript computes the verdict and Solidity must reach the same one, so the
 * two languages cannot accept different records. Stored as columns.
 */
const MATRIX_ERRORS = [
  '',
  'InvalidOutcome',
  'InvalidDeadline',
  'InvalidClosedAt',
  'InconsistentOutcome',
  'InvalidEvidence',
  'InvalidRecordVersion',
  'InvalidOpenedAt',
];
const matrix = {
  errors: MATRIX_ERRORS,
  outcome: [] as number[],
  deadlineKind: [] as number[],
  openedAt: [] as number[],
  dueAt: [] as number[],
  closedAt: [] as number[],
  evidence: [] as number[],
  superseding: [] as number[],
  verdict: [] as number[],
};
for (const kind of [1, 2, 3, 4, 5])
  for (const deadlineKind of [0, 1, 2])
    for (const openedAt of [0, 1000])
      for (const dueAt of [0, 1000, 2000])
        for (const closedAt of [999, 1000, 2000, 2001])
          for (const evidence of [0, 1])
            for (const superseding of [0, 1]) {
              // Drop combinations that repeat an earlier rejection many times over.
              if (openedAt === 0 && (evidence === 1 || superseding === 1)) continue;
              let error = '';
              try {
                LOAN_OUTCOME_V2.parse({
                  ...onTime,
                  outcome: String(kind),
                  deadlineKind: String(deadlineKind),
                  openedAt: String(openedAt),
                  dueAt: String(dueAt),
                  closedAt: String(closedAt),
                  evidenceHash: evidence ? id('matrix-evidence') : ZERO,
                  // Version 1 always. Only its link to `supersedes` varies here.
                  supersedes: superseding ? id('matrix-previous') : ZERO,
                });
              } catch (e) {
                if (!(e instanceof ZwaError)) throw e;
                error = e.code;
              }
              const verdict = MATRIX_ERRORS.indexOf(error);
              if (verdict < 0) throw new Error(`unlisted error ${error}`);
              matrix.outcome.push(kind);
              matrix.deadlineKind.push(deadlineKind);
              matrix.openedAt.push(openedAt);
              matrix.dueAt.push(dueAt);
              matrix.closedAt.push(closedAt);
              matrix.evidence.push(evidence);
              matrix.superseding.push(superseding);
              matrix.verdict.push(verdict);
            }

export const creditVectors = {
  schema: 'zwa.credit.v2',
  status: 'PROVISIONAL',
  evidence: 'SYNTHETIC_TEST_VECTOR',
  notice:
    'Plaintext encodings only. The encrypted-input identifiers are hashes of labels, not ciphertexts.',
  typeHashes: {
    loanTerms: LOAN_TERMS_V2.typeHash,
    loanOutcome: LOAN_OUTCOME_V2.typeHash,
    historyHead: HISTORY_HEAD_V2_TYPEHASH,
    repaymentRecord: REPAYMENT_RECORD_V2_TYPEHASH,
    encryptionDomain: ENCRYPTION_DOMAIN_V2.typeHash,
    repaymentSnapshot: REPAYMENT_SNAPSHOT_V2.typeHash,
    eligibilityResult: ELIGIBILITY_RESULT_V2.typeHash,
  },
  terms,
  termsHash: loanTermsHash(terms),
  flexibleTerms,
  flexibleTermsHash: loanTermsHash(flexibleTerms),
  records: recordVectors,
  encryptionDomain,
  encryptionDomainDigest: encryptionDomainDigest(encryptionDomain),
  encryptedInputs,
  snapshot,
  snapshotDigest: repaymentSnapshotDigest(snapshot),
  result,
  resultDigest: eligibilityResultDigest(result),
  invalidTerms,
  invalidOutcomes,
  invalidSnapshots,
  invalidResults,
  outcomeMatrix: matrix,
  // Unchanged from version 1. Expected column written by hand from the policy.
  thresholds: [
    { onTime: 0, total: 0, expected: 'INSUFFICIENT_HISTORY' },
    { onTime: 2, total: 2, expected: 'INSUFFICIENT_HISTORY' },
    { onTime: 3, total: 3, expected: 'ELIGIBLE' },
    { onTime: 0, total: 3, expected: 'INELIGIBLE' },
    { onTime: 3, total: 4, expected: 'INELIGIBLE' },
    { onTime: 4, total: 5, expected: 'ELIGIBLE' },
    { onTime: 79, total: 100, expected: 'INELIGIBLE' },
    { onTime: 80, total: 100, expected: 'ELIGIBLE' },
    { onTime: 799_999, total: 1_000_000, expected: 'INELIGIBLE' },
    { onTime: 800_000, total: 1_000_000, expected: 'ELIGIBLE' },
  ],
  principalThresholds: [
    { decimals: 18, principal: '100000000000000000000', qualifying: true },
    { decimals: 18, principal: '99999999999999999999', qualifying: false },
    { decimals: 6, principal: '100000000', qualifying: true },
    { decimals: 6, principal: '99999999', qualifying: false },
    // A 6-decimal amount misread as 18 decimals must not qualify.
    { decimals: 18, principal: '100000000', qualifying: false },
  ],
};
