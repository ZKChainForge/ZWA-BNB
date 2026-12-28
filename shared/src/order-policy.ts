/**
 * Clock and configuration rules for an order, kept apart from its encoding.
 *
 *   issue    before any deposit address is shown   (service and client)
 *   execute  when the factory spends the input     (factory)
 *   refund   when the input goes back              (factory)
 *
 * The refund rule takes only immutable order terms, the clock and the factory's
 * own execution record. It has no parameter for a proof, root, policy, token
 * list, pause flag or trading adapter, so none of them can block a refund.
 * Mirrors shared/solidity/OrderPolicyV1.sol.
 */
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { buyFee, feeToken, protocolFee, TRADE_FEE_BPS } from './fees.ts';
import { assertOrderDomain, DIRECTION, isOrderExpired, parseOrder } from './order.ts';
import type { OrderV1 } from './order.ts';

/** Longest time a customer can wait for the refund path to open. */
export const MAX_ORDER_LIFETIME_SECONDS = 86_400n;
/** Leaves time for a conversion, finality and one replacement proof. */
export const MIN_ORDER_LIFETIME_SECONDS = 1_800n;

/** The issuance rules that need only the order and a clock. */
export function assertIssuableTerms(input: unknown, now: bigint): OrderV1 {
  const order = parseOrder(input);
  const expiry = BigInt(order.expiry);
  if (expiry > now + MAX_ORDER_LIFETIME_SECONDS) fail('ExpiryTooFar');
  if (expiry < now + MIN_ORDER_LIFETIME_SECONDS) fail('ExpiryTooSoon');
  if (order.direction === DIRECTION.BUY) {
    buyFee(order);
  } else {
    // Without this floor a seller could set maxFee to zero and trade for free.
    if (BigInt(order.maxFee) < protocolFee(BigInt(order.minOutput), TRADE_FEE_BPS)) {
      fail('MaxFeeTooLow');
    }
    // The proof shows that `recipient` is an approved address. Making it the
    // refund address too means a restricted token can only ever return to an
    // address that was approved before the deposit.
    if (order.refundTo !== order.recipient) fail('SellRefundNotRecipient');
  }
  return order;
}

export interface IssuanceContext {
  now: bigint;
  chainId: string;
  factory: Hex;
  /** USDT on the destination chain. */
  settlementToken: Hex;
  approvedAssets: readonly Hex[];
  policy: { root: string; version: string };
}

/** Everything that must hold before a customer is shown an address to pay. */
export function assertIssuable(input: unknown, context: IssuanceContext): OrderV1 {
  const order = parseOrder(input);
  assertOrderDomain(order, context);
  assertIssuableTerms(order, context.now);
  if (feeToken(order) !== context.settlementToken) fail('UnsupportedSettlementToken');
  const asset = order.direction === DIRECTION.BUY ? order.tokenOut : order.tokenIn;
  if (!context.approvedAssets.includes(asset)) fail('UnsupportedAsset');
  if (order.policyRoot !== context.policy.root || order.policyVersion !== context.policy.version) {
    fail('UnauthorizedPolicy');
  }
  return order;
}

export interface FactoryClock {
  now: bigint;
  chainId: string;
  factory: Hex;
  /** Read from the factory's permanent record, never inferred from the order address. */
  executed: boolean;
}

/**
 * Order-local execution rules. The factory must also check the token list, cap,
 * pause flag, policy and eligibility proof.
 */
export function assertExecutable(input: unknown, clock: FactoryClock): OrderV1 {
  const order = parseOrder(input);
  assertOrderDomain(order, clock);
  if (clock.executed) fail('AlreadyExecuted');
  if (isOrderExpired(order, clock.now)) fail('OrderExpired');
  return order;
}

/** The complete refund rule. The destination is always order.refundTo. */
export function assertRefundable(input: unknown, clock: FactoryClock): Hex {
  const order = parseOrder(input);
  assertOrderDomain(order, clock);
  // After execution only surplus or late funds can remain, and they cannot be spent again.
  if (!clock.executed && !isOrderExpired(order, clock.now)) fail('RefundNotOpen');
  return order.refundTo;
}
