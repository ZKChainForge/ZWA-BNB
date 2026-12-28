/**
 * Protocol fees. Integer basis points, rounded down in the customer's favour.
 *
 * Settlement currency: tokenIn on BUY, tokenOut on SELL. The protocol therefore
 * never collects tokenized securities as a fee.
 */
import { fail } from './errors.ts';
import { DIRECTION, MAX_AMOUNT } from './order.ts';
import type { OrderV1 } from './order.ts';
import type { Hex } from './encoding.ts';

export const BPS_DENOMINATOR = 10_000n;
/** 0.20%. Proposed in the delivery plan; needs Mahesh's ratification. */
export const TRADE_FEE_BPS = 20n;
/** 0.50%: 1.25 USDT on a 250 USDT loan. Proposed in the delivery plan. */
export const LOAN_FEE_BPS = 50n;

export function protocolFee(amount: bigint, bps: bigint): bigint {
  if (amount < 0n || amount > MAX_AMOUNT) fail('InvalidAmount');
  if (bps < 0n || bps > BPS_DENOMINATOR) fail('InvalidFeeBps');
  return (amount * bps) / BPS_DENOMINATOR;
}

export function feeToken(order: OrderV1): Hex {
  return order.direction === DIRECTION.BUY ? order.tokenIn : order.tokenOut;
}

/** Fee on a BUY, checked against the ceiling the customer committed to. */
export function buyFee(order: OrderV1, bps: bigint = TRADE_FEE_BPS): bigint {
  if (order.direction !== DIRECTION.BUY) fail('InvalidDirection');
  return withinMax(protocolFee(BigInt(order.exactInput), bps), order);
}

/** Fee on a SELL, taken from the gross swap output. The net must still meet minOutput. */
export function sellFee(order: OrderV1, grossOutput: bigint, bps: bigint = TRADE_FEE_BPS): bigint {
  if (order.direction !== DIRECTION.SELL) fail('InvalidDirection');
  const fee = withinMax(protocolFee(grossOutput, bps), order);
  if (grossOutput - fee < BigInt(order.minOutput)) fail('InsufficientOutput');
  return fee;
}

function withinMax(fee: bigint, order: OrderV1): bigint {
  if (fee > BigInt(order.maxFee)) fail('FeeExceedsMax');
  return fee;
}
