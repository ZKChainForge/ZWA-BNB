/**
 * The issuer attestation that feeds the FHE credit check, version 2. PROVISIONAL.
 *
 * TRUST MODEL. The authorized credit issuer is trusted for one thing that nobody
 * else can check: that each ciphertext encrypts the score class of the matching
 * public record. The history head shows that the RECORDS are complete and
 * genuine. It says nothing about CIPHERTEXTS. A valid input proof shows that
 * somebody knew the plaintext, not that the plaintext is true. Only the
 * issuer's signature over the exact input identifiers links the two.
 *
 * Mirrors shared/solidity/CreditSnapshotV2.sol.
 */
import { concat, fromHex, keccak, requireExactKeys } from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { recoverSigner } from '../signature.ts';
import { encryptedInputsDigest, encryptionDomainDigest, ENCRYPTION_DOMAIN_V2 } from './encrypted-inputs.ts';
import {
  assertValidCorrection,
  EMPTY_HISTORY_HEAD,
  LOAN_OUTCOME_V2,
  loanOutcomeDigest,
  nextHistoryHead,
  parseLoanOutcome,
} from './loan.ts';
import type { LoanOutcomeV2 } from './loan.ts';
import { classifyRecord, CREDIT_POLICY_V2 } from './policy.ts';
import type { Classification } from './policy.ts';
import { defineStruct, f } from './struct.ts';

/** Location of the finalized event that recorded an outcome. */
export interface SourceEventV2 {
  outcomeDigest: Hex;
  blockNumber: string;
  blockHash: Hex;
  transactionHash: Hex;
  logIndex: string;
  policyVersion: string;
}

const SOURCE_EVENT_V2 = defineStruct<SourceEventV2>('ZWARepaymentRecordV2', 'MalformedRecord', {
  outcomeDigest: f.id('InvalidOutcomeDigest'),
  blockNumber: f.positiveU64('InvalidSourceEvent'),
  blockHash: f.id('InvalidSourceEvent'),
  transactionHash: f.id('InvalidSourceEvent'),
  logIndex: f.u32('InvalidSourceEvent'),
  policyVersion: f.positiveU64('InvalidPolicyVersion'),
});
export const REPAYMENT_RECORD_V2_TYPEHASH = SOURCE_EVENT_V2.typeHash;

/** On the wire a record carries the whole outcome. Its digest covers outcomeDigest. */
export type RepaymentRecordV2 = Omit<SourceEventV2, 'outcomeDigest'> & { outcome: LoanOutcomeV2 };
const RECORD_KEYS = [
  'outcome',
  'blockNumber',
  'blockHash',
  'transactionHash',
  'logIndex',
  'policyVersion',
];

function decodeRecord(input: unknown): { record: RepaymentRecordV2; digest: Hex } {
  const { outcome: rawOutcome, ...event } = requireExactKeys(input, RECORD_KEYS, 'MalformedRecord');
  const outcome = parseLoanOutcome(rawOutcome);
  const source = { outcomeDigest: loanOutcomeDigest(outcome), ...event };
  const { outcomeDigest: _digest, ...parsed } = SOURCE_EVENT_V2.parse(source);
  return { record: { outcome, ...parsed }, digest: SOURCE_EVENT_V2.digest(source) };
}
export const parseRepaymentRecord = (input: unknown): RepaymentRecordV2 => decodeRecord(input).record;
export const repaymentRecordDigest = (input: unknown): Hex => decodeRecord(input).digest;

/** keccak256 of the concatenated record digests, in sequence order. */
export function recordsDigest(records: readonly unknown[]): Hex {
  return keccak(concat(...records.map((record) => fromHex(repaymentRecordDigest(record)))));
}

/** Longest validity of one attestation. Kept short so that a leaked one ages out. */
export const MAX_ATTESTATION_LIFETIME_SECONDS = 86_400n;

export interface RepaymentSnapshotV2 {
  /** The one contract allowed to consume this attestation. */
  consumerChainId: string;
  consumerContract: Hex;
  sourceChainId: string;
  sourceContract: Hex;
  borrowerCommitment: Hex;
  /** Strictly increasing per borrower and consumer. */
  snapshotVersion: string;
  policyVersion: string;
  /** Number of history records, equal to the sequence of the last one. */
  recordCount: string;
  /** Canonical commitment to the whole history. Zero exactly when recordCount is 0. */
  historyHead: Hex;
  recordsDigest: Hex;
  finalizedBlockNumber: string;
  finalizedBlockHash: Hex;
  /** Must equal the recovered signer. */
  issuer: Hex;
  /** Digest of EncryptionDomainV2. */
  encryptionDomain: Hex;
  encryptedInputCount: string;
  /** Digest of the exact encrypted-input identifiers, in order. */
  encryptedInputsDigest: Hex;
  issuedAt: string;
  expiresAt: string;
}

export const REPAYMENT_SNAPSHOT_V2 = defineStruct<RepaymentSnapshotV2>(
  'ZWARepaymentSnapshotV2',
  'MalformedSnapshot',
  {
    consumerChainId: f.chainId('InvalidConsumer'),
    consumerContract: f.address('InvalidConsumer'),
    sourceChainId: f.chainId('InvalidSource'),
    sourceContract: f.address('InvalidSource'),
    borrowerCommitment: f.id('InvalidBorrower'),
    snapshotVersion: f.positiveU64('InvalidSnapshotVersion'),
    policyVersion: f.positiveU64('InvalidPolicyVersion'),
    recordCount: f.u64('InvalidRecordCount'),
    historyHead: f.word('InvalidHistoryHead'),
    recordsDigest: f.id('InvalidRecordsDigest'),
    finalizedBlockNumber: f.positiveU64('InvalidSourceEvent'),
    finalizedBlockHash: f.id('InvalidSourceEvent'),
    issuer: f.address('InvalidIssuer'),
    encryptionDomain: f.id('InvalidEncryptionDomain'),
    encryptedInputCount: f.u64('InvalidEncryptedInputs'),
    encryptedInputsDigest: f.id('InvalidEncryptedInputs'),
    issuedAt: f.positiveU64('InvalidIssuedAt'),
    expiresAt: f.positiveU64('InvalidExpiry'),
  },
  (s) => {
    if ((s.recordCount === 0n) !== (s.historyHead === 0n)) fail('InvalidHistoryHead');
    if (s.expiresAt <= s.issuedAt) fail('InvalidExpiry');
    if (s.expiresAt - s.issuedAt > MAX_ATTESTATION_LIFETIME_SECONDS) fail('InvalidExpiry');
  },
);
export const parseRepaymentSnapshot = REPAYMENT_SNAPSHOT_V2.parse;
/** The 32-byte digest an issuer signs, with no additional prefix. */
export const repaymentSnapshotDigest = REPAYMENT_SNAPSHOT_V2.digest;

/** VALID only when the FHE runtime itself accepted the proof for these identifiers. */
export type InputValidity = 'VALID' | 'INVALID' | 'UNAVAILABLE';

export interface CreditSubmission {
  snapshot: unknown;
  signature: unknown;
  records: unknown;
  encryptionDomain: unknown;
  /** Identifiers of the ciphertexts that will actually be computed on, in order. */
  encryptedInputs: unknown;
}

export interface SnapshotContext {
  now: bigint;
  /** Issuers authorized now. Removing one takes effect on its next submission. */
  authorizedIssuers: readonly Hex[];
  consumerChainId: string;
  consumerContract: Hex;
  approvedSources: readonly { chainId: string; contract: Hex }[];
  /** Loan assets that can be scored. Records in other assets stay in the history. */
  approvedAssets: readonly { token: Hex; decimals: number }[];
  /** From the borrower registry, for the account that asked. */
  borrowerCommitment: Hex;
  policyVersion: string;
  /** Last snapshot this consumer accepted for the borrower. */
  lastAccepted: { snapshotVersion: bigint } | null;
  /**
   * Read from the source chain by the consumer, never taken from the issuer.
   * Null when it could not be read, which rejects.
   */
  source: { count: bigint; head: Hex; finalizedBlockNumber: bigint } | null;
  /** Domain this consumer is configured for. */
  encryptionDomain: unknown;
  /** Asks the FHE runtime to validate the input proof for exactly these identifiers. */
  validateEncryptedInputs: (identifiers: readonly Hex[]) => InputValidity;
}

export interface AuthenticatedRecord {
  record: RepaymentRecordV2;
  superseded: boolean;
  classification: Classification;
  /** Identifier of the ciphertext the issuer attests for this record. */
  encryptedInput: Hex;
}

export interface AuthenticatedCreditInputs {
  /** Bind the eligibility result to this. */
  attestationDigest: Hex;
  snapshot: RepaymentSnapshotV2;
  records: AuthenticatedRecord[];
}

/**
 * Reference acceptance sequence. It throws on the first violation, and returns
 * the inputs that step 6, the FHE computation, may use. It never returns a
 * count, a score or an eligibility decision.
 */
export function verifyCreditSubmission(
  input: CreditSubmission,
  context: SnapshotContext,
): AuthenticatedCreditInputs {
  const snapshot = parseRepaymentSnapshot(input.snapshot);
  const attestationDigest = repaymentSnapshotDigest(snapshot);

  // 1. Authenticate the issuer.
  if (recoverSigner(attestationDigest, input.signature) !== snapshot.issuer) fail('WrongIssuer');
  if (!context.authorizedIssuers.includes(snapshot.issuer)) fail('UnauthorizedIssuer');

  // 2. Source history: approved source, right borrower, complete and fresh.
  const approved = context.approvedSources.some(
    (s) => s.chainId === snapshot.sourceChainId && s.contract === snapshot.sourceContract,
  );
  if (!approved) fail('UnapprovedSource');
  if (snapshot.borrowerCommitment !== context.borrowerCommitment) fail('WrongBorrower');
  if (context.now < BigInt(snapshot.issuedAt)) fail('AttestationNotYetValid');
  if (context.now > BigInt(snapshot.expiresAt)) fail('AttestationExpired');
  const history = verifyHistory(input.records, snapshot, context);

  // 3. Attestation domain and version.
  if (
    snapshot.consumerChainId !== context.consumerChainId ||
    snapshot.consumerContract !== context.consumerContract
  ) {
    fail('WrongConsumer');
  }
  const domain = ENCRYPTION_DOMAIN_V2.parse(input.encryptionDomain);
  if (
    encryptionDomainDigest(domain) !== snapshot.encryptionDomain ||
    snapshot.encryptionDomain !== encryptionDomainDigest(context.encryptionDomain) ||
    domain.hostChainId !== snapshot.consumerChainId ||
    domain.consumerContract !== snapshot.consumerContract
  ) {
    fail('WrongEncryptionDomain');
  }
  if (snapshot.policyVersion !== context.policyVersion) fail('WrongPolicyVersion');
  if (context.lastAccepted !== null) {
    const version = BigInt(snapshot.snapshotVersion);
    if (version === context.lastAccepted.snapshotVersion) fail('ReplayedAttestation');
    if (version < context.lastAccepted.snapshotVersion) fail('StaleSnapshot');
  }

  // 4. These are the exact ciphertexts the issuer signed for, one per record.
  if (encryptedInputsDigest(input.encryptedInputs) !== snapshot.encryptedInputsDigest) {
    fail('EncryptedInputMismatch');
  }
  const identifiers = input.encryptedInputs as Hex[];
  if (
    BigInt(identifiers.length) !== BigInt(snapshot.encryptedInputCount) ||
    snapshot.encryptedInputCount !== snapshot.recordCount
  ) {
    fail('EncryptedInputMismatch', 'one input per record');
  }

  // 5. The runtime accepts them. Anything other than a clear VALID fails closed.
  const validity = context.validateEncryptedInputs(identifiers);
  if (validity === 'UNAVAILABLE') fail('EncryptedInputUnavailable');
  if (validity !== 'VALID') fail('EncryptedInputInvalid');

  // 6. Eligibility is computed over these inputs, by the FHE component.
  return {
    attestationDigest,
    snapshot,
    records: history.map((entry, i) => ({ ...entry, encryptedInput: identifiers[i] as Hex })),
  };
}

function verifyHistory(
  input: unknown,
  snapshot: RepaymentSnapshotV2,
  context: SnapshotContext,
): Omit<AuthenticatedRecord, 'encryptedInput'>[] {
  if (!Array.isArray(input)) return fail('MalformedRecord', 'expected an array');
  if (BigInt(input.length) > CREDIT_POLICY_V2.maxRecords) fail('TooManyRecords');
  if (BigInt(input.length) !== BigInt(snapshot.recordCount)) fail('IncompleteHistory');

  const latest = new Map<Hex, number>();
  const events = new Set<string>();
  const records: RepaymentRecordV2[] = [];
  const superseded = new Set<number>();
  let head = EMPTY_HISTORY_HEAD;
  let previousBlock = 0n;

  input.forEach((raw: unknown, i) => {
    const record = parseRepaymentRecord(raw);
    const { outcome } = record;
    if (
      outcome.sourceChainId !== snapshot.sourceChainId ||
      outcome.sourceContract !== snapshot.sourceContract
    ) {
      fail('UnapprovedSource');
    }
    if (outcome.borrowerCommitment !== snapshot.borrowerCommitment) fail('WrongBorrower');
    if (record.policyVersion !== snapshot.policyVersion) fail('WrongPolicyVersion');
    if (outcome.sequence !== String(i + 1)) fail('SequenceGap');

    const event = `${record.transactionHash}:${record.logIndex}`;
    if (events.has(event)) fail('DuplicateRecord');
    events.add(event);
    const prior = latest.get(outcome.loanId);
    if (outcome.recordVersion === '1') {
      if (prior !== undefined) fail('DuplicateRecord');
    } else {
      if (prior === undefined) return fail('InvalidCorrection', 'nothing to correct');
      assertValidCorrection((records[prior] as RepaymentRecordV2).outcome, outcome);
      superseded.add(prior);
    }
    latest.set(outcome.loanId, i);

    const block = BigInt(record.blockNumber);
    if (block > BigInt(snapshot.finalizedBlockNumber)) fail('UnfinalizedRecord');
    if (block < previousBlock) fail('SequenceGap', 'block order contradicts sequence');
    previousBlock = block;
    head = nextHistoryHead(head, LOAN_OUTCOME_V2.digest(outcome));
    records.push(record);
  });

  if (snapshot.recordsDigest !== recordsDigest(records)) fail('RecordsDigestMismatch');
  if (snapshot.historyHead !== head) fail('HistoryHeadMismatch');
  // The issuer's claim must equal what the source contract stores right now. A
  // loan closed, corrected or reorganized since then changes it.
  if (context.source === null) return fail('SourceHistoryUnavailable');
  if (BigInt(snapshot.finalizedBlockNumber) > context.source.finalizedBlockNumber) {
    fail('UnfinalizedSnapshot');
  }
  if (context.source.count !== BigInt(records.length)) fail('IncompleteHistory');
  if (context.source.head !== head) fail('HistoryHeadMismatch');

  return records.map((record, i) => ({
    record,
    superseded: superseded.has(i),
    classification: classifyRecord(record.outcome, superseded.has(i), context.approvedAssets),
  }));
}
