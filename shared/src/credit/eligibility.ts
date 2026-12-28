/**
 * Offer-bound credit eligibility result, version 2, and the fail-closed waiver
 * rule. PROVISIONAL: how a result is authenticated (native Zama decryption proof
 * or an approved relay) is Akshay's A01 decision.
 * Mirrors shared/solidity/CreditEligibilityV2.sol.
 */
import type { Hex } from '../encoding.ts';
import { loanDisbursement } from '../fees.ts';
import type { LoanDisbursement } from '../fees.ts';
import { loanTermsHash, parseLoanTerms } from './loan.ts';
import type { LoanTermsV2 } from './loan.ts';
import { defineStruct, f } from './struct.ts';

export interface EligibilityResultV2 {
  borrowerCommitment: Hex;
  offerId: Hex;
  loanTermsHash: Hex;
  sourceChainId: string;
  sourceContract: Hex;
  /** Version and digest of the issuer attestation whose ciphertexts were computed on. */
  snapshotVersion: string;
  attestationDigest: Hex;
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

export const ELIGIBILITY_RESULT_V2 = defineStruct<EligibilityResultV2>(
  'ZWAEligibilityResultV2',
  'MalformedEligibility',
  {
    borrowerCommitment: f.id('InvalidBorrower'),
    offerId: f.id('InvalidOfferId'),
    loanTermsHash: f.id('InvalidLoanTermsHash'),
    sourceChainId: f.chainId('InvalidSource'),
    sourceContract: f.address('InvalidSource'),
    snapshotVersion: f.positiveU64('InvalidSnapshotVersion'),
    attestationDigest: f.id('InvalidAttestation'),
    sourceHistoryHead: f.id('InvalidHistoryHead'),
    policyVersion: f.positiveU64('InvalidPolicyVersion'),
    destinationChainId: f.chainId('InvalidChainId'),
    destinationVerifier: f.address('InvalidVerifier'),
    nonce: f.id('InvalidNonce'),
    expiry: f.positiveU64('InvalidExpiry'),
    eligible: f.bool('MalformedEligibility'),
  },
);
export const parseEligibilityResult = ELIGIBILITY_RESULT_V2.parse;
export const eligibilityResultDigest = ELIGIBILITY_RESULT_V2.digest;

/** Outcome of checking the attestation. Only VERIFIED can lead to a waiver. */
export type Authenticity = 'VERIFIED' | 'INVALID' | 'UNAVAILABLE';

export type WaiverDecision = { waived: true } | { waived: false; reason: string };

export interface WaiverRequest {
  result: unknown;
  authenticity: Authenticity;
  terms: LoanTermsV2;
  /** Every value is read by the lending contract. None comes from the borrower. */
  expected: {
    /** Borrower registry: commitment of terms.borrower, and whether it is active. */
    borrowerCommitment: Hex;
    borrowerActive: boolean;
    sourceChainId: string;
    sourceContract: Hex;
    /** Credit contract: the latest attestation it accepted for this borrower. */
    snapshotVersion: string;
    attestationDigest: Hex;
    /** The lending contract's own storage, at decision time. */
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
    if (r.borrowerCommitment !== terms.borrowerCommitment) return deny('WrongBorrower');
    if (expected.borrowerActive !== true) return deny('BorrowerInactive');
    if (r.offerId !== terms.offerId) return deny('WrongOffer');
    if (r.loanTermsHash !== loanTermsHash(terms)) return deny('WrongLoanTerms');
    if (r.sourceChainId !== expected.sourceChainId) return deny('WrongSource');
    if (r.sourceContract !== expected.sourceContract) return deny('WrongSource');
    if (r.snapshotVersion !== expected.snapshotVersion) return deny('StaleSnapshot');
    if (r.attestationDigest !== expected.attestationDigest) return deny('WrongAttestation');
    if (r.sourceHistoryHead !== expected.sourceHistoryHead) return deny('StaleHistory');
    if (r.policyVersion !== expected.policyVersion) return deny('WrongPolicyVersion');
    if (r.destinationChainId !== expected.destinationChainId) return deny('WrongDestination');
    if (r.destinationVerifier !== expected.destinationVerifier) return deny('WrongDestination');
    // The loan itself must be on the chain where the result is consumed.
    if (terms.chainId !== expected.destinationChainId) return deny('WrongDestination');
    if (request.now > BigInt(r.expiry)) return deny('ResultExpired');
    if (request.now > BigInt(terms.offerExpiry)) return deny('OfferExpired');
    if (request.isNonceUsed(r.nonce) !== false) return deny('NonceUsed');
    if (r.eligible !== true) return deny('NotEligible');
    return { waived: true };
  } catch {
    return deny('Malformed');
  }
}

/**
 * What the borrower owes and receives. A denied waiver costs the standard fee.
 * It never blocks the loan, and a waiver never changes debt or market interest.
 */
export function loanDisbursementFor(terms: LoanTermsV2, decision: WaiverDecision): LoanDisbursement {
  return loanDisbursement(
    BigInt(terms.principal),
    decision.waived === true,
    BigInt(terms.protocolFeeBps),
  );
}
