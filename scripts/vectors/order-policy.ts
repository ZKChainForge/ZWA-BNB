/** Fee application, clock rules and gate constants. Expected values are typed in by hand. */
import type { Hex, OrderV1 } from '@zwa/shared';

const EVIDENCE = 'SYNTHETIC_TEST_VECTOR';
const E18 = 10n ** 18n;
const usdt = (whole: bigint, thousandths = 0n) =>
  (whole * E18 + (thousandths * E18) / 1_000n).toString();

export function feeApplicationVectors(orders: { name: string; order: OrderV1 }[]) {
  const sell = orders.find((o) => o.name === 'sell')?.order as OrderV1;
  return {
    schema: 'zwa.fee-application.v1',
    evidence: EVIDENCE,
    // maxFee 0.2 USDT, minOutput 99 USDT.
    sellOrder: { maxFee: sell.maxFee, minOutput: sell.minOutput },
    sell: [
      { name: 'below the ceiling', gross: usdt(99n, 500n), fee: usdt(0n, 199n), net: usdt(99n, 301n), error: '' },
      { name: 'exactly at the ceiling', gross: usdt(100n), fee: usdt(0n, 200n), net: usdt(99n, 800n), error: '' },
      { name: 'better price, fee capped', gross: usdt(101n), fee: usdt(0n, 200n), net: usdt(100n, 800n), error: '' },
      { name: 'much better price', gross: usdt(200n), fee: usdt(0n, 200n), net: usdt(199n, 800n), error: '' },
      { name: 'lowest gross that still nets the minimum', gross: '99198396793587174348', fee: '198396793587174348', net: '99000000000000000000', error: '' },
      { name: 'one unit too little', gross: '99198396793587174347', fee: '0', net: '0', error: 'InsufficientOutput' },
      { name: 'gross equals the minimum', gross: usdt(99n), fee: '0', net: '0', error: 'InsufficientOutput' },
      { name: 'no output', gross: '0', fee: '0', net: '0', error: 'InsufficientOutput' },
    ],
    loan: [
      { name: '250 USDT, standard fee', principal: usdt(250n), waived: false, fee: usdt(1n, 250n), net: usdt(248n, 750n) },
      { name: '250 USDT, waived', principal: usdt(250n), waived: true, fee: '0', net: usdt(250n) },
      { name: 'rounds down', principal: '399', waived: false, fee: '1', net: '398' },
      { name: 'too small for a fee', principal: '199', waived: false, fee: '0', net: '199' },
      { name: 'smallest principal', principal: '1', waived: false, fee: '0', net: '1' },
      {
        name: 'largest principal',
        principal: '340282366920938463463374607431768211455',
        waived: false,
        fee: '1701411834604692317316873037158841057',
        net: '338580955086333771146057734394609370398',
      },
    ],
  };
}

export function orderPolicyVectors(base: OrderV1) {
  const now = 1_799_990_000;
  const other: Hex = `0x${'fb'.repeat(20)}`;
  const sell = {
    direction: '1',
    tokenIn: base.tokenOut,
    tokenOut: base.tokenIn,
    exactInput: (E18 / 2n).toString(),
    minOutput: (99n * E18).toString(),
    refundTo: base.recipient,
  };
  const at = (seconds: number) => ({ expiry: String(now + seconds) });
  const issue = (name: string, patch: object, error: string) => ({
    name,
    order: { ...base, ...patch },
    error,
  });
  const clock = (
    name: string,
    patch: { now?: number; executed?: boolean; chainId?: string; factory?: Hex },
    execute: string,
    refund: string,
  ) => ({
    name,
    now: Number(base.expiry),
    executed: false,
    chainId: base.chainId,
    factory: base.factory,
    ...patch,
    execute,
    refund,
  });
  const expiry = Number(base.expiry);
  return {
    schema: 'zwa.order-policy.v1',
    evidence: EVIDENCE,
    maxLifetimeSeconds: 86_400,
    minLifetimeSeconds: 1_800,
    now,
    issue: [
      issue('buy, shortest lifetime', at(1_800), ''),
      issue('buy, longest lifetime', at(86_400), ''),
      issue('one second too long', at(86_401), 'ExpiryTooFar'),
      issue('one second too short', at(1_799), 'ExpiryTooSoon'),
      issue('already expired', at(-1), 'ExpiryTooSoon'),
      issue('expiry never reached', { expiry: '18446744073709551615' }, 'ExpiryTooFar'),
      issue('buy ceiling below the fee', { ...at(3_600), maxFee: '199999999999999999' }, 'FeeExceedsMax'),
      issue('buy ceiling equal to the fee', { ...at(3_600), maxFee: '200000000000000000' }, ''),
      issue('sell refunds to the approved recipient', { ...sell, ...at(3_600) }, ''),
      issue('sell refunds elsewhere', { ...sell, ...at(3_600), refundTo: base.refundTo }, 'SellRefundNotRecipient'),
      issue('sell without a fee allowance', { ...sell, ...at(3_600), maxFee: '0' }, 'MaxFeeTooLow'),
      issue('sell ceiling one unit too low', { ...sell, ...at(3_600), maxFee: '197999999999999999' }, 'MaxFeeTooLow'),
      issue('sell ceiling at the floor', { ...sell, ...at(3_600), maxFee: '198000000000000000' }, ''),
    ],
    clockOrder: base,
    clock: [
      clock('before expiry', { now: expiry - 1 }, '', 'RefundNotOpen'),
      clock('expiry second', {}, '', 'RefundNotOpen'),
      clock('one second after expiry', { now: expiry + 1 }, 'OrderExpired', ''),
      clock('executed, before expiry', { now: expiry - 1, executed: true }, 'AlreadyExecuted', ''),
      clock('executed, after expiry', { now: expiry + 1, executed: true }, 'AlreadyExecuted', ''),
      clock('wrong chain', { now: expiry + 1, chainId: '56' }, 'WrongChain', 'WrongChain'),
      clock('wrong factory', { now: expiry + 1, factory: other }, 'WrongFactory', 'WrongFactory'),
    ],
  };
}

/**
 * Constants of the funding gate. Typed here by hand, so the code is tested against
 * them. The selector is recomputed by Solidity, cast and Python.
 */
export function fundingGateVectors() {
  return {
    schema: 'zwa.funding-gate.v1',
    evidence: EVIDENCE,
    defaultOrderLifetimeSeconds: 7_200,
    minQuoteRemainingSeconds: 600,
    minSettlementSeconds: 1_200,
    maxObservationAgeSeconds: 60,
    verifyEligibilitySignature:
      'verifyEligibility((uint256,address,uint8,address,address,uint256,uint256,uint256,address,address,uint64,bytes32,uint256,uint64),uint256,bytes)',
    // Printed by `cast sig`, not by our own code.
    verifyEligibilitySelector: '0xdb790981',
  };
}
