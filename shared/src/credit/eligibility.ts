/**
 * Offer-bound credit eligibility result and the fail-closed waiver rule.
 *
 * How a result is authenticated (native Zama decryption proof or an approved
 * relay) is Akshay's A01 decision. This module fixes what is authenticated.
 */
import {
  abiEncodeStatic,
  keccak,
  keccakUtf8,
  parseAddress,
  parseNonzeroBytes32,
  parsePositiveUint,
  parseUint,
  requireExactKeys,
  UINT256_MAX,
  UINT64_MAX,
} from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { protocolFee } from '../fees.ts';
import { MAX_AMOUNT } from '../order.ts';

export interface LoanTermsV1 {
  chainId: string;
  /** ZWA lending contract that will execute the loan. */
  lender: Hex;
  offerId: Hex;
  /** Upstream market identifier. */
  marketId: Hex;
  /** Including the borrower address makes a result useless to anyone else. */
  borrower: Hex;
  collateralToken: Hex;
  collateralAmount: string;
  loanToken: Hex;
  principal: string;
  /** Standard ZWA fee in basis points, charged unless validly waived. */
  protocolFeeBps: string;
  dueAt: string;
  offerExpiry: string;
}

export const LOAN_TERMS_V1_TYPE =
  'ZWALoanTermsV1(uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,address collateralToken,uint256 collateralAmount,address loanToken,uint256 principal,uint16 protocolFeeBps,uint64 dueAt,uint64 offerExpiry)';
export const LOAN_TERMS_V1_TYPEHASH = keccakUtf8(LOAN_TERMS_V1_TYPE);
export const LOAN_TERMS_V1_FIELDS = [
  'chainId',
  'lender',
  'offerId',
  'marketId',
  'borrower',
  'collateralToken',
  'collateralAmount',
  'loanToken',
  'principal',
  'protocolFeeBps',
  'dueAt',
  'offerExpiry',
] as const;

export function parseLoanTerms(input: unknown): LoanTermsV1 {
  const t = requireExactKeys(input, LOAN_TERMS_V1_FIELDS, 'MalformedLoanTerms');
  const collateralToken = parseAddress(t['collateralToken'], 'InvalidToken');
  const loanToken = parseAddress(t['loanToken'], 'InvalidToken');
  if (collateralToken === loanToken) fail('IdenticalTokens');
  return {
    chainId: parsePositiveUint(t['chainId'], UINT256_MAX, 'InvalidChainId').toString(),
    lender: parseAddress(t['lender'], 'InvalidLender'),
    offerId: parseNonzeroBytes32(t['offerId'], 'InvalidOfferId'),
    marketId: parseNonzeroBytes32(t['marketId'], 'InvalidMarketId'),
    borrower: parseAddress(t['borrower'], 'InvalidBorrower'),
    collateralToken,
    collateralAmount: parsePositiveUint(
      t['collateralAmount'],
      MAX_AMOUNT,
      'InvalidCollateral',
    ).toString(),
    loanToken,
    principal: parsePositiveUint(t['principal'], MAX_AMOUNT, 'InvalidPrincipal').toString(),
    protocolFeeBps: parseUint(t['protocolFeeBps'], 10_000n, 'InvalidFeeBps').toString(),
    dueAt: parsePositiveUint(t['dueAt'], UINT64_MAX, 'InvalidDueAt').toString(),
    offerExpiry: parsePositiveUint(t['offerExpiry'], UINT64_MAX, 'InvalidExpiry').toString(),
  };
}

export function loanTermsHash(input: unknown): Hex {
  const t = parseLoanTerms(input);
  return keccak(
    abiEncodeStatic([
      LOAN_TERMS_V1_TYPEHASH,
      BigInt(t.chainId),
      t.lender,
      t.offerId,
      t.marketId,
      t.borrower,
      t.collateralToken,
      BigInt(t.collateralAmount),
      t.loanToken,
      BigInt(t.principal),
      BigInt(t.protocolFeeBps),
      BigInt(t.dueAt),
      BigInt(t.offerExpiry),
    ]),
  );
}

export interface EligibilityResultV1 {
  borrowerCommitment: Hex;
  offerId: Hex;
  loanTermsHash: Hex;
  sourceChainId: string;
  sourceContract: Hex;
  /** `snapshotVersion` of the repayment snapshot the computation used. */
  sourceRecordVersion: string;
  /**
   * History head the computation covered. The lending contract compares it with
   * the head it stores now, so any loan closed since then voids the result.
   */
  sourceHistoryHead: Hex;
  policyVersion: string;
  destinationChainId: string;
  destinationVerifier: Hex;
  nonce: Hex;
  expiry: string;
  eligible: boolean;
}

export const ELIGIBILITY_RESULT_V1_TYPE =
  'ZWAEligibilityResultV1(bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 sourceRecordVersion,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible)';
export const ELIGIBILITY_RESULT_V1_TYPEHASH = keccakUtf8(ELIGIBILITY_RESULT_V1_TYPE);
export const ELIGIBILITY_RESULT_V1_FIELDS = [
  'borrowerCommitment',
  'offerId',
  'loanTermsHash',
  'sourceChainId',
  'sourceContract',
  'sourceRecordVersion',
  'sourceHistoryHead',
  'policyVersion',
  'destinationChainId',
  'destinationVerifier',
  'nonce',
  'expiry',
  'eligible',
] as const;

export function parseEligibilityResult(input: unknown): EligibilityResultV1 {
  const r = requireExactKeys(input, ELIGIBILITY_RESULT_V1_FIELDS, 'MalformedEligibility');
  if (typeof r['eligible'] !== 'boolean') fail('MalformedEligibility', 'eligible must be boolean');
  return {
    borrowerCommitment: parseNonzeroBytes32(r['borrowerCommitment'], 'InvalidBorrower'),
    offerId: parseNonzeroBytes32(r['offerId'], 'InvalidOfferId'),
    loanTermsHash: parseNonzeroBytes32(r['loanTermsHash'], 'InvalidLoanTermsHash'),
    sourceChainId: parsePositiveUint(r['sourceChainId'], UINT256_MAX, 'InvalidSource').toString(),
    sourceContract: parseAddress(r['sourceContract'], 'InvalidSource'),
    sourceRecordVersion: parsePositiveUint(
      r['sourceRecordVersion'],
      UINT64_MAX,
      'InvalidRecordVersion',
    ).toString(),
    sourceHistoryHead: parseNonzeroBytes32(r['sourceHistoryHead'], 'InvalidHistoryHead'),
    policyVersion: parsePositiveUint(
      r['policyVersion'],
      UINT64_MAX,
      'InvalidPolicyVersion',
    ).toString(),
    destinationChainId: parsePositiveUint(
      r['destinationChainId'],
      UINT256_MAX,
      'InvalidChainId',
    ).toString(),
    destinationVerifier: parseAddress(r['destinationVerifier'], 'InvalidVerifier'),
    nonce: parseNonzeroBytes32(r['nonce'], 'InvalidNonce'),
    expiry: parsePositiveUint(r['expiry'], UINT64_MAX, 'InvalidExpiry').toString(),
    eligible: r['eligible'] === true,
  };
}

export function eligibilityResultDigest(input: unknown): Hex {
  const r = parseEligibilityResult(input);
  return keccak(
    abiEncodeStatic([
      ELIGIBILITY_RESULT_V1_TYPEHASH,
      r.borrowerCommitment,
      r.offerId,
      r.loanTermsHash,
      BigInt(r.sourceChainId),
      r.sourceContract,
      BigInt(r.sourceRecordVersion),
      r.sourceHistoryHead,
      BigInt(r.policyVersion),
      BigInt(r.destinationChainId),
      r.destinationVerifier,
      r.nonce,
      BigInt(r.expiry),
      r.eligible ? 1n : 0n,
    ]),
  );
}

/** Outcome of checking the attestation. Only VERIFIED can lead to a waiver. */
export type Authenticity = 'VERIFIED' | 'INVALID' | 'UNAVAILABLE';

export type WaiverDecision = { waived: true } | { waived: false; reason: string };

export interface WaiverRequest {
  result: unknown;
  authenticity: Authenticity;
  terms: LoanTermsV1;
  expected: {
    borrowerCommitment: Hex;
    sourceChainId: string;
    sourceContract: Hex;
    sourceRecordVersion: string;
    /** Read from the lending contract at decision time. */
    sourceHistoryHead: Hex;
    policyVersion: string;
    destinationChainId: string;
    destinationVerifier: Hex;
  };
  now: bigint;
  isNonceUsed: (nonce: Hex) => boolean;
}

/**
 * Reference waiver rule. Total: it never throws, and every path other than a
 * fully matching, authentic, fresh and positive result denies the waiver.
 */
export function evaluateWaiver(request: WaiverRequest): WaiverDecision {
  const deny = (reason: string): WaiverDecision => ({ waived: false, reason });
  try {
    if (request.result === null || request.result === undefined) return deny('NoResult');
    if (request.authenticity !== 'VERIFIED') return deny('Unauthenticated');
    const r = parseEligibilityResult(request.result);
    const terms = parseLoanTerms(request.terms);
    const { expected } = request;
    if (r.borrowerCommitment !== expected.borrowerCommitment) return deny('WrongBorrower');
    if (r.offerId !== terms.offerId) return deny('WrongOffer');
    if (r.loanTermsHash !== loanTermsHash(terms)) return deny('WrongLoanTerms');
    if (r.sourceChainId !== expected.sourceChainId) return deny('WrongSource');
    if (r.sourceContract !== expected.sourceContract) return deny('WrongSource');
    if (r.sourceRecordVersion !== expected.sourceRecordVersion) return deny('StaleRecordVersion');
    if (r.sourceHistoryHead !== expected.sourceHistoryHead) return deny('StaleHistory');
    if (r.policyVersion !== expected.policyVersion) return deny('WrongPolicyVersion');
    if (r.destinationChainId !== expected.destinationChainId) return deny('WrongDestination');
    if (r.destinationVerifier !== expected.destinationVerifier) return deny('WrongDestination');
    if (request.now > BigInt(r.expiry)) return deny('ResultExpired');
    if (request.now > BigInt(terms.offerExpiry)) return deny('OfferExpired');
    if (request.isNonceUsed(r.nonce) !== false) return deny('NonceUsed');
    if (r.eligible !== true) return deny('NotEligible');
    return { waived: true };
  } catch {
    return deny('Malformed');
  }
}

/** ZWA's own fee. A denied waiver costs the standard fee; it never blocks the loan. */
export function loanProtocolFee(terms: LoanTermsV1, decision: WaiverDecision): bigint {
  if (decision.waived === true) return 0n;
  return protocolFee(BigInt(terms.principal), BigInt(terms.protocolFeeBps));
}
