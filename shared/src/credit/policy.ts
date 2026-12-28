/**
 * Demonstration credit policy, version 1. Not a real underwriting policy.
 *
 * Counting and thresholding are deliberately NOT implemented here. The FHE
 * implementation belongs to Akshay, and the plaintext oracle that checks it
 * lives in tests/reference/ where no release code can import it.
 */
import { fail } from '../errors.ts';

export const CREDIT_POLICY_V1 = {
  version: 1n,
  /** Whole tokens, not atomic units. See `minQualifyingPrincipal`. */
  minPrincipalWholeTokens: 100n,
  minQualifyingLoans: 3n,
  /** Eligible when thresholdDenominator * onTime >= thresholdNumerator * total. */
  thresholdNumerator: 4n,
  thresholdDenominator: 5n,
  /** Upper bound on counted loans, so 5 * onTime stays inside a 32-bit integer. */
  maxQualifyingLoans: 1_000_000n,
} as const;

/**
 * 100 USDT in atomic units. USDT on BNB Smart Chain has 18 decimals, not the 6
 * used on Ethereum and Tron, so decimals always come from the approved-token
 * configuration and are never assumed or read from a record.
 */
export function minQualifyingPrincipal(decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) fail('InvalidDecimals');
  return CREDIT_POLICY_V1.minPrincipalWholeTokens * 10n ** BigInt(decimals);
}

export function isQualifyingPrincipal(principal: bigint, decimals: number): boolean {
  return principal >= minQualifyingPrincipal(decimals);
}
