/**
 * Canonical repayment history consumed by the FHE credit component.
 *
 * Three layers, each hashed as abi.encode(TYPEHASH, ...fields):
 *
 *  LoanOutcomeV1        facts the lending contract knows when a loan closes.
 *                       The contract chains their digests into an append-only
 *                       per-borrower head, which is what exposes omissions.
 *  RepaymentRecordV1    an outcome plus the finalized event it was read from.
 *  RepaymentSnapshotV1  one borrower's complete record set, signed by an
 *                       authorized issuer for one consumer contract.
 */
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  abiEncodeStatic,
  concat,
  fromHex,
  keccak,
  keccakUtf8,
  parseAddress,
  parseBytes32,
  parseNonzeroBytes32,
  parsePositiveUint,
  parseUint,
  requireExactKeys,
  UINT256_MAX,
  UINT64_MAX,
} from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { MAX_AMOUNT } from '../order.ts';
import { CREDIT_POLICY_V1, isQualifyingPrincipal } from './policy.ts';

const UINT32_MAX = (1n << 32n) - 1n;

/** 0 is invalid on purpose: zeroed storage must never read as a good outcome. */
export const OUTCOME = { ON_TIME: '1', LATE: '2', DEFAULT: '3', LIQUIDATED: '4' } as const;
export type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

export interface LoanOutcomeV1 {
  sourceChainId: string;
  sourceContract: Hex;
  loanId: Hex;
  /** Persistent pseudonymous identifier assigned at enrollment. */
  borrowerCommitment: Hex;
  principalToken: Hex;
  /** Original principal in atomic units of principalToken. */
  principal: string;
  outcome: Outcome;
  /** Unix seconds. 0 means the source has no enforceable due date. */
  dueAt: string;
  closedAt: string;
  /** 1, 2, 3, ... per borrower and source contract, without gaps. */
  sequence: string;
}

export const LOAN_OUTCOME_V1_TYPE =
  'ZWALoanOutcomeV1(uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,address principalToken,uint256 principal,uint8 outcome,uint64 dueAt,uint64 closedAt,uint64 sequence)';
export const LOAN_OUTCOME_V1_TYPEHASH = keccakUtf8(LOAN_OUTCOME_V1_TYPE);
export const LOAN_OUTCOME_V1_FIELDS = [
  'sourceChainId',
  'sourceContract',
  'loanId',
  'borrowerCommitment',
  'principalToken',
  'principal',
  'outcome',
  'dueAt',
  'closedAt',
  'sequence',
] as const;

export function parseLoanOutcome(input: unknown): LoanOutcomeV1 {
  const o = requireExactKeys(input, LOAN_OUTCOME_V1_FIELDS, 'MalformedOutcome');
  const outcome = parseUint(o['outcome'], 255n, 'InvalidOutcome').toString();
  if (!(Object.values(OUTCOME) as string[]).includes(outcome)) fail('InvalidOutcome');
  const dueAt = parseUint(o['dueAt'], UINT64_MAX, 'InvalidDueAt');
  const closedAt = parsePositiveUint(o['closedAt'], UINT64_MAX, 'InvalidClosedAt');
  // Punctuality is only meaningful against an enforceable due date.
  if (outcome === OUTCOME.ON_TIME && (dueAt === 0n || closedAt > dueAt)) {
    fail('InconsistentOutcome', 'ON_TIME requires closedAt <= dueAt');
  }
  if (outcome === OUTCOME.LATE && (dueAt === 0n || closedAt <= dueAt)) {
    fail('InconsistentOutcome', 'LATE requires closedAt > dueAt');
  }
  return {
    sourceChainId: parsePositiveUint(o['sourceChainId'], UINT256_MAX, 'InvalidSource').toString(),
    sourceContract: parseAddress(o['sourceContract'], 'InvalidSource'),
    loanId: parseNonzeroBytes32(o['loanId'], 'InvalidLoanId'),
    borrowerCommitment: parseNonzeroBytes32(o['borrowerCommitment'], 'InvalidBorrower'),
    principalToken: parseAddress(o['principalToken'], 'InvalidPrincipalToken'),
    principal: parsePositiveUint(o['principal'], MAX_AMOUNT, 'InvalidPrincipal').toString(),
    outcome: outcome as Outcome,
    dueAt: dueAt.toString(),
    closedAt: closedAt.toString(),
    sequence: parsePositiveUint(o['sequence'], UINT64_MAX, 'InvalidSequence').toString(),
  };
}

export function loanOutcomeDigest(input: unknown): Hex {
  const o = parseLoanOutcome(input);
  return keccak(
    abiEncodeStatic([
      LOAN_OUTCOME_V1_TYPEHASH,
      BigInt(o.sourceChainId),
      o.sourceContract,
      o.loanId,
      o.borrowerCommitment,
      o.principalToken,
      BigInt(o.principal),
      BigInt(o.outcome),
      BigInt(o.dueAt),
      BigInt(o.closedAt),
      BigInt(o.sequence),
    ]),
  );
}

export const HISTORY_HEAD_V1_TYPEHASH = keccakUtf8(
  'ZWAHistoryHeadV1(bytes32 previousHead,bytes32 outcomeDigest)',
);
export const EMPTY_HISTORY_HEAD: Hex = `0x${'00'.repeat(32)}`;

/** The lending contract applies this once per terminal loan and stores the result. */
export function nextHistoryHead(previousHead: Hex, outcomeDigest: Hex): Hex {
  return keccak(
    abiEncodeStatic([
      HISTORY_HEAD_V1_TYPEHASH,
      parseBytes32(previousHead, 'InvalidHistoryHead'),
      parseNonzeroBytes32(outcomeDigest, 'InvalidOutcomeDigest'),
    ]),
  );
}

export interface RepaymentRecordV1 {
  outcome: LoanOutcomeV1;
  /** Finalized source event reference. */
  blockNumber: string;
  blockHash: Hex;
  transactionHash: Hex;
  logIndex: string;
  /** Starts at 1; incremented only when a published record is corrected. */
  recordVersion: string;
  policyVersion: string;
}

export const REPAYMENT_RECORD_V1_TYPE =
  'ZWARepaymentRecordV1(bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 recordVersion,uint64 policyVersion)';
export const REPAYMENT_RECORD_V1_TYPEHASH = keccakUtf8(REPAYMENT_RECORD_V1_TYPE);
export const REPAYMENT_RECORD_V1_FIELDS = [
  'outcome',
  'blockNumber',
  'blockHash',
  'transactionHash',
  'logIndex',
  'recordVersion',
  'policyVersion',
] as const;

export function parseRepaymentRecord(input: unknown): RepaymentRecordV1 {
  const r = requireExactKeys(input, REPAYMENT_RECORD_V1_FIELDS, 'MalformedRecord');
  return {
    outcome: parseLoanOutcome(r['outcome']),
    blockNumber: parsePositiveUint(r['blockNumber'], UINT64_MAX, 'InvalidSourceEvent').toString(),
    blockHash: parseNonzeroBytes32(r['blockHash'], 'InvalidSourceEvent'),
    transactionHash: parseNonzeroBytes32(r['transactionHash'], 'InvalidSourceEvent'),
    logIndex: parseUint(r['logIndex'], UINT32_MAX, 'InvalidSourceEvent').toString(),
    recordVersion: parsePositiveUint(
      r['recordVersion'],
      UINT64_MAX,
      'InvalidRecordVersion',
    ).toString(),
    policyVersion: parsePositiveUint(
      r['policyVersion'],
      UINT64_MAX,
      'InvalidPolicyVersion',
    ).toString(),
  };
}

export function repaymentRecordDigest(input: unknown): Hex {
  const r = parseRepaymentRecord(input);
  return keccak(
    abiEncodeStatic([
      REPAYMENT_RECORD_V1_TYPEHASH,
      loanOutcomeDigest(r.outcome),
      BigInt(r.blockNumber),
      r.blockHash,
      r.transactionHash,
      BigInt(r.logIndex),
      BigInt(r.recordVersion),
      BigInt(r.policyVersion),
    ]),
  );
}

/** keccak256 of the concatenated record digests, in sequence order. */
export function recordsDigest(records: readonly unknown[]): Hex {
  return keccak(concat(...records.map((record) => fromHex(repaymentRecordDigest(record)))));
}

export interface RepaymentSnapshotV1 {
  /** The one contract allowed to consume this snapshot. */
  consumerChainId: string;
  consumerContract: Hex;
  sourceChainId: string;
  sourceContract: Hex;
  borrowerCommitment: Hex;
  /** Strictly increasing per borrower. This is the "source record version" of a result. */
  snapshotVersion: string;
  policyVersion: string;
  recordCount: string;
  historyHead: Hex;
  recordsDigest: Hex;
  finalizedBlockNumber: string;
  finalizedBlockHash: Hex;
  issuedAt: string;
}

export const REPAYMENT_SNAPSHOT_V1_TYPE =
  'ZWARepaymentSnapshotV1(uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,uint64 issuedAt)';
export const REPAYMENT_SNAPSHOT_V1_TYPEHASH = keccakUtf8(REPAYMENT_SNAPSHOT_V1_TYPE);
export const REPAYMENT_SNAPSHOT_V1_FIELDS = [
  'consumerChainId',
  'consumerContract',
  'sourceChainId',
  'sourceContract',
  'borrowerCommitment',
  'snapshotVersion',
  'policyVersion',
  'recordCount',
  'historyHead',
  'recordsDigest',
  'finalizedBlockNumber',
  'finalizedBlockHash',
  'issuedAt',
] as const;

export function parseRepaymentSnapshot(input: unknown): RepaymentSnapshotV1 {
  const s = requireExactKeys(input, REPAYMENT_SNAPSHOT_V1_FIELDS, 'MalformedSnapshot');
  const u64 = (key: string, code: string) =>
    parsePositiveUint(s[key], UINT64_MAX, code).toString();
  return {
    consumerChainId: parsePositiveUint(
      s['consumerChainId'],
      UINT256_MAX,
      'InvalidConsumer',
    ).toString(),
    consumerContract: parseAddress(s['consumerContract'], 'InvalidConsumer'),
    sourceChainId: parsePositiveUint(s['sourceChainId'], UINT256_MAX, 'InvalidSource').toString(),
    sourceContract: parseAddress(s['sourceContract'], 'InvalidSource'),
    borrowerCommitment: parseNonzeroBytes32(s['borrowerCommitment'], 'InvalidBorrower'),
    snapshotVersion: u64('snapshotVersion', 'InvalidSnapshotVersion'),
    policyVersion: u64('policyVersion', 'InvalidPolicyVersion'),
    recordCount: parseUint(s['recordCount'], UINT64_MAX, 'InvalidRecordCount').toString(),
    historyHead: parseBytes32(s['historyHead'], 'InvalidHistoryHead'),
    recordsDigest: parseNonzeroBytes32(s['recordsDigest'], 'InvalidRecordsDigest'),
    finalizedBlockNumber: u64('finalizedBlockNumber', 'InvalidSourceEvent'),
    finalizedBlockHash: parseNonzeroBytes32(s['finalizedBlockHash'], 'InvalidSourceEvent'),
    issuedAt: u64('issuedAt', 'InvalidIssuedAt'),
  };
}

/** The 32-byte digest an issuer signs, with no additional prefix. */
export function repaymentSnapshotDigest(input: unknown): Hex {
  const s = parseRepaymentSnapshot(input);
  return keccak(
    abiEncodeStatic([
      REPAYMENT_SNAPSHOT_V1_TYPEHASH,
      BigInt(s.consumerChainId),
      s.consumerContract,
      BigInt(s.sourceChainId),
      s.sourceContract,
      s.borrowerCommitment,
      BigInt(s.snapshotVersion),
      BigInt(s.policyVersion),
      BigInt(s.recordCount),
      s.historyHead,
      s.recordsDigest,
      BigInt(s.finalizedBlockNumber),
      s.finalizedBlockHash,
      BigInt(s.issuedAt),
    ]),
  );
}

/**
 * Recover the signer of a 65-byte r || s || v signature (v is 27 or 28).
 * High-s signatures are rejected, matching common Solidity ECDSA libraries.
 */
export function recoverSigner(digest: Hex, signature: unknown): Hex {
  if (typeof signature !== 'string' || !/^0x[0-9a-f]{130}$/.test(signature)) {
    return fail('InvalidSignature');
  }
  const bytes = fromHex(signature as Hex);
  const v = bytes[64];
  if (v !== 27 && v !== 28) return fail('InvalidSignature');
  try {
    const parsed = secp256k1.Signature.fromBytes(bytes.slice(0, 64), 'compact').addRecoveryBit(
      v - 27,
    );
    if (parsed.hasHighS()) return fail('InvalidSignature');
    const publicKey = parsed.recoverPublicKey(fromHex(digest)).toBytes(false);
    return `0x${keccak(publicKey.slice(1)).slice(-40)}`;
  } catch {
    return fail('InvalidSignature');
  }
}

export interface SnapshotContext {
  consumerChainId: string;
  consumerContract: Hex;
  authorizedIssuers: readonly Hex[];
  /** Approved lending sources and the principal token each one accepts. */
  approvedSources: readonly {
    chainId: string;
    contract: Hex;
    principalToken: Hex;
    principalDecimals: number;
  }[];
  policyVersion: string;
  /** 0 when no snapshot has been accepted for this borrower yet. */
  lastSnapshotVersion: bigint;
  /**
   * Count and head read directly from the source contract at the finalized
   * block, not from the issuer. Null when they could not be read, which rejects.
   */
  sourceHistory: { count: bigint; head: Hex } | null;
}

export interface ValidatedRecord {
  record: RepaymentRecordV1;
  qualifying: boolean;
}

/**
 * Reference acceptance rules for a signed snapshot. Throws on the first
 * violation. It returns validated records, never a count, a score or an
 * eligibility decision.
 */
export function verifyRepaymentSnapshot(
  input: { snapshot: unknown; records: unknown; signature: unknown },
  context: SnapshotContext,
): ValidatedRecord[] {
  const snapshot = parseRepaymentSnapshot(input.snapshot);

  const signer = recoverSigner(repaymentSnapshotDigest(snapshot), input.signature);
  if (!context.authorizedIssuers.includes(signer)) fail('UnauthorizedIssuer');
  if (
    snapshot.consumerChainId !== context.consumerChainId ||
    snapshot.consumerContract !== context.consumerContract
  ) {
    fail('WrongConsumer');
  }
  const source = context.approvedSources.find(
    (s) => s.chainId === snapshot.sourceChainId && s.contract === snapshot.sourceContract,
  );
  if (source === undefined) return fail('UnapprovedSource');
  if (snapshot.policyVersion !== context.policyVersion) fail('WrongPolicyVersion');
  if (BigInt(snapshot.snapshotVersion) <= context.lastSnapshotVersion) fail('StaleSnapshot');

  if (!Array.isArray(input.records)) return fail('MalformedRecord', 'expected an array');
  if (BigInt(input.records.length) !== BigInt(snapshot.recordCount)) fail('IncompleteHistory');
  if (BigInt(input.records.length) > CREDIT_POLICY_V1.maxQualifyingLoans) fail('TooManyRecords');

  const loanIds = new Set<string>();
  const events = new Set<string>();
  let head = EMPTY_HISTORY_HEAD;
  let previousBlock = 0n;
  const validated = input.records.map((raw: unknown, i): ValidatedRecord => {
    const record = parseRepaymentRecord(raw);
    const { outcome } = record;
    if (
      outcome.sourceChainId !== snapshot.sourceChainId ||
      outcome.sourceContract !== snapshot.sourceContract
    ) {
      fail('UnapprovedSource');
    }
    if (outcome.borrowerCommitment !== snapshot.borrowerCommitment) fail('WrongBorrower');
    if (outcome.principalToken !== source.principalToken) fail('UnapprovedPrincipalToken');
    if (record.policyVersion !== snapshot.policyVersion) fail('WrongPolicyVersion');

    const event = `${record.transactionHash}:${record.logIndex}`;
    if (loanIds.has(outcome.loanId) || events.has(event)) fail('DuplicateRecord');
    loanIds.add(outcome.loanId);
    events.add(event);

    if (outcome.sequence !== String(i + 1)) fail('SequenceGap');
    const block = BigInt(record.blockNumber);
    if (block > BigInt(snapshot.finalizedBlockNumber)) fail('UnfinalizedRecord');
    if (block < previousBlock) fail('SequenceGap', 'block order contradicts sequence');
    previousBlock = block;

    head = nextHistoryHead(head, loanOutcomeDigest(outcome));
    return {
      record,
      qualifying: isQualifyingPrincipal(BigInt(outcome.principal), source.principalDecimals),
    };
  });

  if (snapshot.recordsDigest !== recordsDigest(input.records)) fail('RecordsDigestMismatch');
  if (snapshot.historyHead !== head) fail('HistoryHeadMismatch');
  // The decisive check: the issuer's claim must equal what the source contract stored.
  if (context.sourceHistory === null) return fail('SourceHistoryUnavailable');
  if (context.sourceHistory.count !== BigInt(validated.length)) fail('IncompleteHistory');
  if (context.sourceHistory.head !== head) fail('HistoryHeadMismatch');
  return validated;
}
