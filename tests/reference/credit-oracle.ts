/**
 * PLAINTEXT TEST ORACLE. THIS IS NOT FHE.
 *
 * An independent statement of the demonstration credit policy, used to check
 * the results of Akshay's encrypted implementation. It must never be imported
 * by app, service, shared, credit or contract code; tests/boundaries.test.ts
 * enforces that. It provides no confidentiality and cannot grant a waiver.
 */
export type OracleVerdict = 'INSUFFICIENT_HISTORY' | 'ELIGIBLE' | 'INELIGIBLE';

const MAX_LOANS = 1_000_000n;

export function creditOracle(onTimeLoans: bigint, totalLoans: bigint): OracleVerdict {
  if (onTimeLoans < 0n || totalLoans < 0n) throw new RangeError('negative count');
  if (onTimeLoans > totalLoans) throw new RangeError('onTime exceeds total');
  if (totalLoans > MAX_LOANS) throw new RangeError('too many loans');
  if (totalLoans < 3n) return 'INSUFFICIENT_HISTORY';
  return 5n * onTimeLoans >= 4n * totalLoans ? 'ELIGIBLE' : 'INELIGIBLE';
}
