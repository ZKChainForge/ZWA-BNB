/**
 * Credential and policy root rules shared by the service, the issuer tooling and
 * the registry contract. Mirrors shared/solidity/IRootRegistryAdminV1.sol.
 */
import { parseFieldRoot } from './encoding.ts';
import { fail } from './errors.ts';

/** A rotation gives the previous root no grace unless grace is requested explicitly. */
export const DEFAULT_ROOT_GRACE_SECONDS = 0n;
/** Upper bound for an approved additions-only rotation. */
export const MAX_ROOT_GRACE_SECONDS = 3_600n;

/** `acceptedUntil` comes from the registry. Zero means never approved, retired or cut off. */
export function isRootAccepted(acceptedUntil: bigint, now: bigint): boolean {
  return acceptedUntil !== 0n && now <= acceptedUntil;
}

/**
 * Grace is allowed only when no credential was removed or changed. The registry
 * cannot see leaves, so the issuer must run this before asking for grace.
 */
export function assertAdditionsOnly(
  previousLeaves: readonly string[],
  nextLeaves: readonly string[],
): void {
  previousLeaves.forEach((leaf, i) => {
    if (nextLeaves[i] !== leaf) fail('NotAdditionsOnly', `leaf ${i} was changed or removed`);
  });
  const all = nextLeaves.map((leaf) => parseFieldRoot(leaf, 'InvalidCredentialLeaf').toString());
  if (new Set(all).size !== all.length) fail('InvalidCredentialLeaf', 'duplicate leaf');
}
