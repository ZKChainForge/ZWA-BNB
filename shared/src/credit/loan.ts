/**
 * Loan terms and terminal outcomes, version 2. PROVISIONAL until V01 reports on
 * real market behaviour. Mirrors shared/solidity/LoanV2.sol, including every
 * rejection and its error name.
 *
 * Version 1 is withdrawn: it could not represent a repaid loan that never had a
 * deadline, and it had no opening time.
 */
import { abiEncodeStatic, keccak, keccakUtf8, parseBytes32, parseNonzeroBytes32 } from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { defineStruct, f } from './struct.ts';

/** 0 is invalid on purpose: zeroed storage must never read as a good outcome. */
export const OUTCOME = {
  ON_TIME: '1',
  LATE: '2',
  DEFAULT: '3',
  LIQUIDATED: '4',
  /** Fully repaid, and there was no deadline to meet. Never counts as on time. */
  REPAID_NO_DEADLINE: '5',
} as const;
export type Outcome = (typeof OUTCOME)[keyof typeof OUTCOME];

export const DEADLINE_KIND = {
  /** Flexible loan. dueAt is 0. */
  NONE: '0',
  /** A target set by ZWA in the terms. The market does not enforce it. */
  ZWA_POLICY: '1',
  /** A maturity that the underlying market itself enforces. */
  MARKET_MATURITY: '2',
} as const;

const MAX_DECIMALS = 30n;

export interface LoanTermsV2 {
  chainId: string;
  /** ZWA lending contract that will execute the loan. */
  lender: Hex;
  offerId: Hex;
  /** Upstream market identifier. */
  marketId: Hex;
  /** Including the borrower address makes a result useless to anyone else. */
  borrower: Hex;
  /** From the borrower registry when the offer is made. Zero if not enrolled. */
  borrowerCommitment: Hex;
  collateralToken: Hex;
  collateralAmount: string;
  loanToken: Hex;
  loanTokenDecimals: string;
  /** Debt at opening. ZWA's fee comes out of the disbursement and never off the debt. */
  principal: string;
  /** Standard ZWA fee in basis points, charged unless validly waived. */
  protocolFeeBps: string;
  deadlineKind: string;
  /** Unix seconds. 0 exactly when deadlineKind is NONE. Fixed before the loan opens. */
  dueAt: string;
  /** Last second at which the loan may open. */
  offerExpiry: string;
}

export const LOAN_TERMS_V2 = defineStruct<LoanTermsV2>(
  'ZWALoanTermsV2',
  'MalformedLoanTerms',
  {
    chainId: f.chainId('InvalidChainId'),
    lender: f.address('InvalidLender'),
    offerId: f.id('InvalidOfferId'),
    marketId: f.id('InvalidMarketId'),
    borrower: f.address('InvalidBorrower'),
    borrowerCommitment: f.word('InvalidBorrower'),
    collateralToken: f.address('InvalidToken'),
    collateralAmount: f.amount('InvalidCollateral'),
    loanToken: f.address('InvalidToken'),
    loanTokenDecimals: f.u8('InvalidDecimals', MAX_DECIMALS),
    principal: f.amount('InvalidPrincipal'),
    protocolFeeBps: f.u16('InvalidFeeBps', 10_000n),
    deadlineKind: f.u8('InvalidDeadline', 2n),
    dueAt: f.u64('InvalidDeadline'),
    offerExpiry: f.positiveU64('InvalidExpiry'),
  },
  (t) => {
    if (t.collateralToken === t.loanToken) fail('IdenticalTokens');
    if ((t.deadlineKind === 0n) !== (t.dueAt === 0n)) fail('InvalidDeadline');
    // A loan opens no later than offerExpiry, so this keeps every deadline after
    // the opening, and recording a repayment can never fail on the timestamps.
    if (t.dueAt !== 0n && t.dueAt <= t.offerExpiry) fail('InvalidDeadline');
  },
);

export interface LoanOutcomeV2 {
  sourceChainId: string;
  sourceContract: Hex;
  loanId: Hex;
  /** Persistent pseudonymous identifier assigned at enrollment. */
  borrowerCommitment: Hex;
  /** Digest of the terms fixed before the loan opened, including its deadline. */
  loanTermsHash: Hex;
  principalToken: Hex;
  principalDecimals: string;
  /** Original principal in atomic units of principalToken. */
  principal: string;
  outcome: Outcome;
  deadlineKind: string;
  openedAt: string;
  dueAt: string;
  closedAt: string;
  /**
   * Digest of the market state or event that shows a default or liquidation.
   * Zero for a repayment, which the lending contract observes directly.
   */
  evidenceHash: Hex;
  /** 1, 2, 3, ... per borrower and source contract, without gaps, corrections included. */
  sequence: string;
  /** 1 for the first record of a loan, then +1 for each correction. */
  recordVersion: string;
  /** Digest of the record this one corrects. Zero exactly when recordVersion is 1. */
  supersedes: Hex;
}

export const LOAN_OUTCOME_V2 = defineStruct<LoanOutcomeV2>(
  'ZWALoanOutcomeV2',
  'MalformedOutcome',
  {
    sourceChainId: f.chainId('InvalidSource'),
    sourceContract: f.address('InvalidSource'),
    loanId: f.id('InvalidLoanId'),
    borrowerCommitment: f.id('InvalidBorrower'),
    loanTermsHash: f.id('InvalidLoanTermsHash'),
    principalToken: f.address('InvalidPrincipalToken'),
    principalDecimals: f.u8('InvalidDecimals', MAX_DECIMALS),
    principal: f.amount('InvalidPrincipal'),
    outcome: f.u8('InvalidOutcome'),
    deadlineKind: f.u8('InvalidDeadline', 2n),
    openedAt: f.positiveU64('InvalidOpenedAt'),
    dueAt: f.u64('InvalidDeadline'),
    closedAt: f.u64('InvalidClosedAt'),
    evidenceHash: f.word('InvalidEvidence'),
    sequence: f.positiveU64('InvalidSequence'),
    recordVersion: f.positiveU64('InvalidRecordVersion'),
    supersedes: f.word('InvalidRecordVersion'),
  },
  (o) => {
    if (o.outcome < 1n || o.outcome > 5n) fail('InvalidOutcome');
    if ((o.deadlineKind === 0n) !== (o.dueAt === 0n)) fail('InvalidDeadline');
    if (o.dueAt !== 0n && o.dueAt <= o.openedAt) fail('InvalidDeadline', 'not after opening');
    if (o.closedAt < o.openedAt) fail('InvalidClosedAt', 'before opening');
    const adverseEvent = o.outcome === 3n || o.outcome === 4n;
    if (!adverseEvent && BigInt(classifyRepayment(o.dueAt, o.closedAt)) !== o.outcome) {
      fail('InconsistentOutcome');
    }
    if (adverseEvent !== (o.evidenceHash !== 0n)) fail('InvalidEvidence');
    if ((o.recordVersion === 1n) !== (o.supersedes === 0n)) fail('InvalidRecordVersion');
  },
);

/** The one correct outcome of a full repayment. The deadline second itself is on time. */
export function classifyRepayment(dueAt: bigint, closedAt: bigint): Outcome {
  if (dueAt === 0n) return OUTCOME.REPAID_NO_DEADLINE;
  return closedAt <= dueAt ? OUTCOME.ON_TIME : OUTCOME.LATE;
}

export const parseLoanTerms = LOAN_TERMS_V2.parse;
export const loanTermsHash = LOAN_TERMS_V2.digest;
export const parseLoanOutcome = LOAN_OUTCOME_V2.parse;
export const loanOutcomeDigest = LOAN_OUTCOME_V2.digest;

/**
 * Every fact fixed at opening must come from the authenticated terms. This is
 * what stops a deadline being added, moved or removed after the loan opened.
 */
export function assertOutcomeMatchesTerms(outcomeInput: unknown, termsInput: unknown): void {
  const o = parseLoanOutcome(outcomeInput);
  const t = parseLoanTerms(termsInput);
  if (
    o.loanTermsHash !== loanTermsHash(t) ||
    o.sourceChainId !== t.chainId ||
    o.sourceContract !== t.lender ||
    o.borrowerCommitment !== t.borrowerCommitment ||
    o.principalToken !== t.loanToken ||
    o.principalDecimals !== t.loanTokenDecimals ||
    o.principal !== t.principal ||
    o.deadlineKind !== t.deadlineKind ||
    o.dueAt !== t.dueAt ||
    BigInt(o.openedAt) > BigInt(t.offerExpiry)
  ) {
    fail('TermsMismatch');
  }
}

/** What a correction may change. Everything else identifies the loan and is permanent. */
const CORRECTABLE = ['outcome', 'closedAt', 'evidenceHash', 'sequence', 'recordVersion', 'supersedes'];

/** A correction is a new record that names the one it replaces. Nothing is ever deleted. */
export function assertValidCorrection(previousInput: unknown, nextInput: unknown): void {
  const previous = parseLoanOutcome(previousInput);
  const next = parseLoanOutcome(nextInput);
  if (
    next.supersedes !== loanOutcomeDigest(previous) ||
    BigInt(next.recordVersion) !== BigInt(previous.recordVersion) + 1n
  ) {
    fail('InvalidCorrection');
  }
  for (const key of LOAN_OUTCOME_V2.fields) {
    if (!CORRECTABLE.includes(key) && next[key] !== previous[key]) fail('InvalidCorrection', key);
  }
}

export const HISTORY_HEAD_V2_TYPEHASH = keccakUtf8(
  'ZWAHistoryHeadV2(bytes32 previousHead,bytes32 outcomeDigest)',
);
export const EMPTY_HISTORY_HEAD: Hex = `0x${'00'.repeat(32)}`;

/** The lending contract applies this once per record, corrections included. */
export function nextHistoryHead(previousHead: Hex, outcomeDigest: Hex): Hex {
  return keccak(
    abiEncodeStatic([
      HISTORY_HEAD_V2_TYPEHASH,
      parseBytes32(previousHead, 'InvalidHistoryHead'),
      parseNonzeroBytes32(outcomeDigest, 'InvalidOutcomeDigest'),
    ]),
  );
}
