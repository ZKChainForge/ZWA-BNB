/**
 * Protocol fees. Integer basis points, rounded down in the customer's favour.
 * Mirrors shared/solidity/ProtocolFeesV1.sol.
 *
 * Settlement currency: tokenIn on BUY, tokenOut on SELL. The protocol therefore
 * never collects tokenized securities as a fee. For the supported pairs the
 * settlement currency is USDT.
 */
import { fail } from './errors.ts';
import { DIRECTION, MAX_AMOUNT } from './order.ts';
import type { OrderV1 } from './order.ts';
import type { Hex } from './encoding.ts';

export const BPS_DENOMINATOR = 10_000n;
/** 0.20%, approved in M00-R1. */
export const TRADE_FEE_BPS = 20n;
/** 0.50%, approved in M00-R1: 1.25 USDT on a 250 USDT loan. */
export const LOAN_FEE_BPS = 50n;

export function protocolFee(amount: bigint, bps: bigint): bigint {
  if (amount < 0n || amount > MAX_AMOUNT) fail('InvalidAmount');
  if (bps < 0n || bps > BPS_DENOMINATOR) fail('InvalidFeeBps');
  return (amount * bps) / BPS_DENOMINATOR;
}

export function feeToken(order: OrderV1): Hex {
  return order.direction === DIRECTION.BUY ? order.tokenIn : order.tokenOut;
}

/**
 * Fee on a BUY. It depends only on exactInput, so an order whose ceiling is too
 * low can never execute. Issuance refuses such an order before it is funded.
 */
export function buyFee(order: OrderV1, bps: bigint = TRADE_FEE_BPS): bigint {
  if (order.direction !== DIRECTION.BUY) fail('InvalidDirection');
  const fee = protocolFee(BigInt(order.exactInput), bps);
  if (fee > BigInt(order.maxFee)) fail('FeeExceedsMax');
  return fee;
}

/**
 * Fee on a SELL: min(calculated fee, authorized maxFee), taken from the gross
 * swap output. Capping instead of reverting means a better price can never make
 * a valid order fail. The net amount must still meet minOutput.
 */
export function sellFee(order: OrderV1, grossOutput: bigint, bps: bigint = TRADE_FEE_BPS): bigint {
  if (order.direction !== DIRECTION.SELL) fail('InvalidDirection');
  const calculated = protocolFee(grossOutput, bps);
  const maxFee = BigInt(order.maxFee);
  const fee = calculated < maxFee ? calculated : maxFee;
  if (grossOutput - fee < BigInt(order.minOutput)) fail('InsufficientOutput');
  return fee;
}

export interface LoanDisbursement {
  /** Debt at opening. The fee never reduces it, and a waiver never changes it. */
  principalOwed: bigint;
  /** ZWA's fee, deducted from the disbursed amount. Zero with a valid waiver. */
  protocolFee: bigint;
  /** What the borrower receives: principalOwed - protocolFee. */
  netDisbursement: bigint;
}

export function loanDisbursement(
  principal: bigint,
  waived: boolean,
  bps: bigint = LOAN_FEE_BPS,
): LoanDisbursement {
  const fee = waived === true ? 0n : protocolFee(principal, bps);
  if (principal <= 0n || principal > MAX_AMOUNT) fail('InvalidAmount');
  return { principalOwed: principal, protocolFee: fee, netDisbursement: principal - fee };
}
