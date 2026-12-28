/**
 * The immutable funding request behind an order.
 *
 * order.refundTo covers tokens on BNB Chain. It cannot cover ZEC that 1Click
 * returns before any token reaches the order, because the order encoding has no
 * field for a Zcash address. This request binds that address, the funding route
 * and the owner to the order commitment. The service stores the digest once, and
 * rejects any later request for the same order that differs.
 *
 * It is private application data. It is never published or sent to a contract.
 */
import {
  abiEncodeStatic,
  keccak,
  keccakUtf8,
  parseAddress,
  parseNonzeroBytes32,
  requireExactKeys,
} from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { DIRECTION, orderCommitment, parseOrder } from './order.ts';

export const FUNDING_KIND = { ZEC_1CLICK: '1', DIRECT_TOKEN: '2' } as const;

export type FundingRouteV1 =
  /** BUY: shielded or transparent ZEC, converted by 1Click. */
  | { kind: 'ZEC_1CLICK'; zcashRefundAddress: string }
  /** SELL: the seller sends tokenIn to the order address. Refunds use order.refundTo. */
  | { kind: 'DIRECT_TOKEN' };

export const FUNDING_REQUEST_V1_TYPE =
  'ZWAFundingRequestV1(bytes32 orderCommitment,address owner,uint8 fundingKind,bytes32 upstreamRefundHash)';
export const FUNDING_REQUEST_V1_TYPEHASH = keccakUtf8(FUNDING_REQUEST_V1_TYPE);

/** Syntax only. The wallet and 1Click decide whether the address is usable. */
export const ZCASH_ADDRESS_PATTERN = /^(u1|zs1|t1|t3)[A-Za-z0-9]+$/;
const ZERO: Hex = `0x${'00'.repeat(32)}`;

export function parseFundingRoute(input: unknown): FundingRouteV1 {
  if (typeof input !== 'object' || input === null) return fail('MalformedFundingRoute');
  const kind = (input as { kind?: unknown }).kind;
  if (kind === 'DIRECT_TOKEN') {
    requireExactKeys(input, ['kind'], 'MalformedFundingRoute');
    return { kind };
  }
  if (kind !== 'ZEC_1CLICK') return fail('MalformedFundingRoute');
  const { zcashRefundAddress } = requireExactKeys(
    input,
    ['kind', 'zcashRefundAddress'],
    'MalformedFundingRoute',
  );
  if (
    typeof zcashRefundAddress !== 'string' ||
    zcashRefundAddress.length > 512 ||
    !ZCASH_ADDRESS_PATTERN.test(zcashRefundAddress)
  ) {
    return fail('InvalidZcashRefundAddress');
  }
  return { kind, zcashRefundAddress };
}

/** A BUY is funded with ZEC through 1Click and a SELL with the token itself. */
export function assertRouteMatchesDirection(orderInput: unknown, route: FundingRouteV1): void {
  const expected = parseOrder(orderInput).direction === DIRECTION.BUY ? 'ZEC_1CLICK' : 'DIRECT_TOKEN';
  if (route.kind !== expected) fail('WrongFundingRoute');
}

export function fundingRequestDigest(orderInput: unknown, ownerInput: unknown, routeInput: unknown): Hex {
  const route = parseFundingRoute(routeInput);
  assertRouteMatchesDirection(orderInput, route);
  return keccak(
    abiEncodeStatic([
      FUNDING_REQUEST_V1_TYPEHASH,
      orderCommitment(orderInput),
      parseAddress(ownerInput, 'InvalidOwner'),
      BigInt(FUNDING_KIND[route.kind]),
      route.kind === 'ZEC_1CLICK' ? keccakUtf8(route.zcashRefundAddress) : ZERO,
    ]),
  );
}

/**
 * Reference rule for resubmission. Production needs a unique database index on
 * the order commitment, written in the same transaction as the order.
 */
export class FundingRequestRegistry {
  readonly #claims = new Map<Hex, Hex>();

  claim(commitment: Hex, digest: Hex): 'NEW' | 'EXISTING' {
    const key = parseNonzeroBytes32(commitment, 'InvalidCommitment');
    const existing = this.#claims.get(key);
    if (existing === undefined) {
      this.#claims.set(key, parseNonzeroBytes32(digest, 'InvalidFundingRequest'));
      return 'NEW';
    }
    if (existing !== digest) fail('FundingRequestConflict');
    return 'EXISTING';
  }
}
