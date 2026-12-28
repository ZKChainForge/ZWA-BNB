/**
 * Demonstration credit policy, version 2. PROVISIONAL, and not a real
 * underwriting policy. The thresholds are the ones agreed for version 1. Version
 * 2 only states how the new outcome and unsupported assets are treated.
 *
 * Counting and thresholding are deliberately NOT implemented here. The FHE
 * implementation belongs to Akshay, and the plaintext oracle that checks it
 * lives in tests/reference/ where no release code can import it.
 */
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { OUTCOME } from './loan.ts';
import type { LoanOutcomeV2 } from './loan.ts';

export const CREDIT_POLICY_V2 = {
  version: 2n,
  /** Whole tokens, not atomic units. See `minQualifyingPrincipal`. */
  minPrincipalWholeTokens: 100n,
  minQualifyingLoans: 3n,
  /** Eligible when thresholdDenominator * onTime >= thresholdNumerator * total. */
  thresholdNumerator: 4n,
  thresholdDenominator: 5n,
  /**
   * Arithmetic bound only: 5 * onTime stays inside a 32-bit integer. It says
   * nothing about how many records an FHE runtime or a contract can process.
   * Nobody has measured that. The workable limit is an output of A01.
   */
  maxRecords: 1_000_000n,
} as const;

/**
 * 100 USDT in atomic units. USDT on BNB Smart Chain has 18 decimals, not the 6
 * used on Ethereum and Tron, so decimals always come from the approved-token
 * configuration and are never assumed or read from a record.
 */
export function minQualifyingPrincipal(decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 30) fail('InvalidDecimals');
  return CREDIT_POLICY_V2.minPrincipalWholeTokens * 10n ** BigInt(decimals);
}

export function isQualifyingPrincipal(principal: bigint, decimals: number): boolean {
  return principal >= minQualifyingPrincipal(decimals);
}

/** Value encrypted for each history record. 0 must stay "excluded", the harmless default. */
export const SCORE_CLASS = { EXCLUDED: '0', ON_TIME: '1', ADVERSE: '2' } as const;
export type ScoreClass = (typeof SCORE_CLASS)[keyof typeof SCORE_CLASS];

export interface Classification {
  scoreClass: ScoreClass;
  reason: 'COUNTED' | 'SUPERSEDED' | 'UNSUPPORTED_ASSET' | 'BELOW_MINIMUM' | 'NO_DEADLINE' | 'DECIMALS_MISMATCH';
}

/**
 * How one record counts. Every record stays in the authoritative history
 * whatever this returns. An exclusion depends on the asset, the size, a missing
 * deadline or a correction. It never depends on the outcome being bad.
 */
export function classifyRecord(
  outcome: LoanOutcomeV2,
  superseded: boolean,
  approvedAssets: readonly { token: Hex; decimals: number }[],
): Classification {
  const excluded = (reason: Classification['reason']): Classification => ({
    scoreClass: SCORE_CLASS.EXCLUDED,
    reason,
  });
  if (superseded) return excluded('SUPERSEDED');
  const adverse =
    outcome.outcome !== OUTCOME.ON_TIME && outcome.outcome !== OUTCOME.REPAID_NO_DEADLINE;
  const asset = approvedAssets.find((a) => a.token === outcome.principalToken);
  if (asset === undefined) return excluded('UNSUPPORTED_ASSET');
  if (outcome.principalDecimals !== String(asset.decimals)) {
    // The size cannot be trusted. It may count against the borrower, never for them.
    return {
      scoreClass: adverse ? SCORE_CLASS.ADVERSE : SCORE_CLASS.EXCLUDED,
      reason: 'DECIMALS_MISMATCH',
    };
  }
  if (!isQualifyingPrincipal(BigInt(outcome.principal), asset.decimals)) {
    return excluded('BELOW_MINIMUM');
  }
  if (outcome.outcome === OUTCOME.REPAID_NO_DEADLINE) return excluded('NO_DEADLINE');
  return { scoreClass: adverse ? SCORE_CLASS.ADVERSE : SCORE_CLASS.ON_TIME, reason: 'COUNTED' };
}
