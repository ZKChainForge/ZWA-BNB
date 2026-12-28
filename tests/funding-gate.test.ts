/** The funding gate: one test for every way it must refuse, and what it must not touch. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertExecutable,
  assertRefundable,
  authorizeFunding,
  consumeFundingAuthorization,
  DEFAULT_ORDER_LIFETIME_SECONDS,
  EMPTY_CODE_HASH,
  fundingRequestDigest,
  keccakUtf8,
  liveOrderResponse,
  MAX_OBSERVATION_AGE_SECONDS,
  MAX_ORDER_LIFETIME_SECONDS,
  MIN_ORDER_LIFETIME_SECONDS,
  MIN_QUOTE_REMAINING_SECONDS,
  MIN_SETTLEMENT_SECONDS,
  ORDER_STATES,
  ORDER_TRANSITIONS,
  orderCommitment,
  predictOrderAddress,
  PROBE_INIT_CODE_HASH,
  VERIFY_ELIGIBILITY_SELECTOR,
  VERIFY_ELIGIBILITY_SIGNATURE,
} from '@zwa/shared';
import type {
  ChainObservation,
  FundingAuthorization,
  FundingGateInput,
  FundingRecord,
  FundingRelease,
  Hex,
  LiveOrderRecord,
  OrderState,
  OrderV1,
  UpstreamQuote,
} from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const NOW = 1_799_990_000n;
const vectors = loadVectors('order-v1.json').valid;
const at = (seconds: bigint) => (NOW + seconds).toString();
const buy: OrderV1 = { ...vectors[0].order, expiry: at(7_200n) };
const sell: OrderV1 = { ...vectors[1].order, refundTo: vectors[1].order.recipient, expiry: at(7_200n) };

const INIT_CODE_HASH = keccakUtf8('reviewed order contract, for tests only');
const KEY_HASH = keccakUtf8('verification key, for tests only');
const OWNER: Hex = `0x${'0a'.repeat(20)}`;
const OTHER: Hex = `0x${'ee'.repeat(20)}`;
const ZEC = { kind: 'ZEC_1CLICK', zcashRefundAddress: 'u1fixturehonestrefundaddress' };
const ZERO: Hex = `0x${'00'.repeat(32)}`;
const ROOT = '456';

interface Patch {
  now?: bigint;
  release?: Partial<FundingRelease>;
  record?: Partial<FundingRecord>;
  observed?: Partial<ChainObservation>;
  quote?: Partial<UpstreamQuote> | null;
}

/** Everything as it must be for `order`. A patch then breaks one thing. */
function gate(order: OrderV1, patch: Patch = {}): FundingGateInput {
  const isBuy = order.direction === '0';
  const route = isBuy ? ZEC : { kind: 'DIRECT_TOKEN' };
  const orderAddress = predictOrderAddress(order, INIT_CODE_HASH);
  const quote: UpstreamQuote = {
    swapType: 'EXACT_OUTPUT',
    depositAddress: 't1fixtureonlydeposit',
    zecAmountZatoshis: '250000000',
    destinationChainId: order.chainId,
    destinationToken: order.tokenIn,
    recipient: orderAddress,
    amountOut: order.exactInput,
    refundAddress: ZEC.zcashRefundAddress,
    expiresAt: Number(NOW + 1_800n),
  };
  return {
    now: patch.now ?? NOW,
    release: {
      chainId: order.chainId,
      factory: order.factory,
      initCodeHash: INIT_CODE_HASH,
      verificationKeyHash: KEY_HASH,
      markets: [buy, sell].map(({ direction, tokenIn, tokenOut, exactInput }) => ({
        direction,
        tokenIn,
        tokenOut,
        status: 'OPEN',
        maxExactInput: BigInt(exactInput),
      })),
      ...patch.release,
    },
    record: {
      order,
      state: 'AWAITING_PAYMENT',
      owner: OWNER,
      route,
      fundingRequestDigest: fundingRequestDigest(order, OWNER, route),
      eligibility: 'PRECHECK_PASSED',
      ...patch.record,
    },
    observed: {
      observedAt: NOW,
      chainId: order.chainId,
      initCodeHash: INIT_CODE_HASH,
      orderAddress,
      executedAt: 0n,
      paused: false,
      isPolicyAuthorized: (root, version) =>
        root === order.policyRoot && version === order.policyVersion,
      credentialRootAcceptedUntil: (root) => (root === ROOT ? NOW + 60n : 0n),
      verificationKeyHash: KEY_HASH,
      verification: {
        orderCommitment: orderCommitment(order),
        credentialRoot: ROOT,
        returned: VERIFY_ELIGIBILITY_SELECTOR,
      },
      ...patch.observed,
    },
    quote: !isBuy || patch.quote === null ? null : { ...quote, ...patch.quote },
  };
}
const open = (patch: Patch) => gate(buy, patch);

// ----------------------------------------------------------------- passes

test('constants match the vector file and the approved lifetimes', () => {
  const v = loadVectors('funding-gate-v1.json');
  assert.equal(MIN_ORDER_LIFETIME_SECONDS, 1_800n);
  assert.equal(DEFAULT_ORDER_LIFETIME_SECONDS, BigInt(v.defaultOrderLifetimeSeconds));
  assert.equal(MAX_ORDER_LIFETIME_SECONDS, 86_400n);
  assert.equal(MIN_QUOTE_REMAINING_SECONDS, BigInt(v.minQuoteRemainingSeconds));
  assert.equal(MIN_SETTLEMENT_SECONDS, BigInt(v.minSettlementSeconds));
  assert.equal(MAX_OBSERVATION_AGE_SECONDS, BigInt(v.maxObservationAgeSeconds));
  assert.equal(VERIFY_ELIGIBILITY_SIGNATURE, v.verifyEligibilitySignature);
  assert.equal(VERIFY_ELIGIBILITY_SELECTOR, v.verifyEligibilitySelector);
  assert.equal(PROBE_INIT_CODE_HASH, loadVectors('create2-v1.json').probeInitCodeHash);
});

test('a BUY that meets every condition gets an instruction to pay the quoted ZEC address', () => {
  const authorization = authorizeFunding(gate(buy));
  assert.equal(authorization.orderCommitment, orderCommitment(buy));
  assert.equal(authorization.destination, predictOrderAddress(buy, INIT_CODE_HASH));
  assert.deepEqual(authorization.instruction, {
    provider: 'NEAR_INTENTS_1CLICK',
    swapType: 'EXACT_OUTPUT',
    depositAddress: 't1fixtureonlydeposit',
    zecAmountZatoshis: '250000000',
    quoteExpiresAt: Number(NOW + 1_800n),
  });
});

test('a SELL that meets every condition gets an instruction to pay the recomputed order address', () => {
  assert.deepEqual(authorizeFunding(gate(sell)).instruction, {
    provider: 'DIRECT_TOKEN_TRANSFER',
    token: sell.tokenIn,
    depositAddress: predictOrderAddress(sell, INIT_CODE_HASH),
    amount: sell.exactInput,
  });
});

test('the limits themselves are accepted', () => {
  const shortest = { ...buy, expiry: at(MIN_ORDER_LIFETIME_SECONDS) };
  const quote = { expiresAt: Number(NOW + MIN_QUOTE_REMAINING_SECONDS) };
  authorizeFunding(gate(shortest, { quote }));
  authorizeFunding(gate({ ...buy, expiry: at(MAX_ORDER_LIFETIME_SECONDS) }));
  authorizeFunding(open({ observed: { observedAt: NOW - MAX_OBSERVATION_AGE_SECONDS } }));
  authorizeFunding(open({ observed: { observedAt: NOW + MAX_OBSERVATION_AGE_SECONDS } }));
  authorizeFunding(open({ observed: { credentialRootAcceptedUntil: () => NOW } }));
});

// ---------------------------------------------------------------- refusals

const market = (patch: object) => ({
  release: { markets: gate(buy).release.markets.map((m) => ({ ...m, ...patch })) },
});
const verification = (patch: object) => ({
  observed: { verification: { ...gate(buy).observed.verification, ...patch } as never },
});
const { nonce: _nonce, ...withoutNonce } = buy;
const attacker = { kind: 'ZEC_1CLICK', zcashRefundAddress: 'u1fixtureattackerrefundaddress' };

const refusals: [condition: string, name: string, code: string, input: () => FundingGateInput][] = [
  ['order', 'field missing', 'MalformedOrder', () => open({ record: { order: withoutNonce } })],
  ['order', 'extra field', 'MalformedOrder', () => open({ record: { order: { ...buy, note: 'x' } } })],
  ['order', 'invalid term', 'InvalidMaxFee', () => open({ record: { order: { ...buy, maxFee: buy.exactInput } } })],
  ['order', 'fee ceiling too low to execute', 'FeeExceedsMax', () => gate({ ...buy, maxFee: '1' })],

  ['network', 'release on an unsupported chain', 'UnsupportedNetwork', () => gate({ ...buy, chainId: '1' })],
  ['network', 'order for another chain', 'WrongChain', () => open({ release: { chainId: '56' } })],
  ['network', 'RPC endpoint on another chain', 'WrongChain', () => open({ observed: { chainId: '56' } })],
  ['network', 'old chain state', 'StaleObservation', () => open({ observed: { observedAt: NOW - 61n } })],
  ['network', 'chain state from the future', 'StaleObservation', () => open({ observed: { observedAt: NOW + 61n } })],
  ['factory', 'order for another factory', 'WrongFactory', () => open({ release: { factory: OTHER } })],

  ['init code', 'zero on both sides', 'InvalidInitCodeHash', () => open({ release: { initCodeHash: ZERO }, observed: { initCodeHash: ZERO } })],
  ['init code', 'missing', 'InvalidInitCodeHash', () => open({ release: { initCodeHash: undefined as never } })],
  ['init code', 'hash of nothing', 'InvalidInitCodeHash', () => open({ release: { initCodeHash: EMPTY_CODE_HASH }, observed: { initCodeHash: EMPTY_CODE_HASH } })],
  ['init code', 'test probe', 'InvalidInitCodeHash', () => open({ release: { initCodeHash: PROBE_INIT_CODE_HASH }, observed: { initCodeHash: PROBE_INIT_CODE_HASH } })],
  ['init code', 'factory uses other code', 'InitCodeHashMismatch', () => open({ observed: { initCodeHash: keccakUtf8('other') } })],
  ['destination', 'factory names another address', 'DestinationMismatch', () => open({ observed: { orderAddress: OTHER } })],
  ['destination', 'quote pays another address', 'QuoteMismatch', () => open({ quote: { recipient: OTHER } })],

  ['market', 'nothing approved', 'UnsupportedMarket', () => open({ release: { markets: [] } })],
  ['market', 'other asset', 'UnsupportedMarket', () => open(market({ tokenOut: OTHER }))],
  ['market', 'other settlement token', 'UnsupportedMarket', () => open(market({ tokenIn: OTHER }))],
  ['market', 'only the other direction approved', 'UnsupportedMarket', () => open(market({ direction: '1' }))],
  ['market', 'approved twice with different limits', 'UnsupportedMarket', () => open({ release: { markets: [...gate(buy).release.markets, ...gate(buy).release.markets] } })],
  ['market', 'paused', 'MarketNotOpen', () => open(market({ status: 'PAUSED' }))],
  ['market', 'unverified', 'MarketNotOpen', () => open(market({ status: 'UNVERIFIED' }))],
  ['cap', 'one unit above', 'OrderCapExceeded', () => open(market({ maxExactInput: BigInt(buy.exactInput) - 1n }))],
  ['cap', 'not configured', 'OrderCapExceeded', () => open(market({ maxExactInput: undefined }))],
  ['pause', 'paused', 'ProtocolPaused', () => open({ observed: { paused: true } })],
  ['pause', 'state unknown', 'ProtocolPaused', () => open({ observed: { paused: undefined as never } })],

  ['eligibility', 'no proof', 'EligibilityNotVerified', () => open({ record: { eligibility: 'NOT_SUBMITTED' } })],
  ['eligibility', 'rejected proof', 'EligibilityNotVerified', () => open({ record: { eligibility: 'REJECTED' } })],
  ['eligibility', 'fixture proof', 'EligibilityNotVerified', () => open({ record: { eligibility: 'NOT_VERIFIED_FIXTURE' } })],
  ['eligibility', 'verifier could not be called', 'EligibilityUnavailable', () => open({ observed: { verification: null } })],
  ['eligibility', 'verifier reverted', 'EligibilityNotVerified', () => open(verification({ returned: null }))],
  ['eligibility', 'verifier returned something else', 'EligibilityNotVerified', () => open(verification({ returned: '0xffffffff' }))],
  ['eligibility', 'proof of another order', 'EligibilityNotVerified', () => open(verification({ orderCommitment: orderCommitment(sell) }))],
  ['eligibility', 'verifier with another key', 'WrongVerifier', () => open({ observed: { verificationKeyHash: keccakUtf8('other') } })],
  ['eligibility', 'no key configured', 'WrongVerifier', () => open({ release: { verificationKeyHash: undefined as never } })],
  ['eligibility', 'key hash zero on both sides', 'WrongVerifier', () => open({ release: { verificationKeyHash: ZERO }, observed: { verificationKeyHash: ZERO } })],
  ['replacement', 'new proof required', 'ReplacementProofRequired', () => open({ record: { eligibility: 'REPLACEMENT_REQUIRED' } })],
  ['policy root', 'not authorized', 'UnauthorizedPolicy', () => open({ observed: { isPolicyAuthorized: () => false } })],
  ['policy root', 'right root, other version', 'UnauthorizedPolicy', () => open({ observed: { isPolicyAuthorized: (_, version) => version === '999' } })],
  ['policy root', 'answer is not a boolean', 'UnauthorizedPolicy', () => open({ observed: { isPolicyAuthorized: () => '0x' as never } })],
  ['credential root', 'retired', 'CredentialRootNotAccepted', () => open({ observed: { credentialRootAcceptedUntil: () => 0n } })],
  ['credential root', 'grace ended a second ago', 'CredentialRootNotAccepted', () => open({ observed: { credentialRootAcceptedUntil: () => NOW - 1n } })],
  ['credential root', 'proof under an unknown root', 'CredentialRootNotAccepted', () => open(verification({ credentialRoot: '457' }))],

  ['order lifetime', 'one second too short', 'ExpiryTooSoon', () => gate({ ...buy, expiry: at(1_799n) })],
  ['order lifetime', 'one second too long', 'ExpiryTooFar', () => gate({ ...buy, expiry: at(86_401n) })],
  ['order lifetime', 'SELL too short', 'ExpiryTooSoon', () => gate({ ...sell, expiry: at(1_799n) })],
  ['quote lifetime', 'one second too short', 'QuoteExpiresTooSoon', () => open({ quote: { expiresAt: Number(NOW + 599n) } })],
  ['quote lifetime', 'ends too close to the order expiry', 'QuoteOutlivesOrder', () => open({ quote: { expiresAt: Number(NOW + 6_001n) } })],
  ['quote lifetime', 'not a time', 'QuoteMismatch', () => open({ quote: { expiresAt: Number.NaN } })],

  ['route', 'BUY without a quote', 'QuoteRequired', () => open({ quote: null })],
  ['route', 'SELL with a quote', 'QuoteMismatch', () => ({ ...gate(sell), quote: gate(buy).quote })],
  ['route', 'ZEC refund address changed', 'FundingRequestConflict', () => open({ record: { route: attacker }, quote: { refundAddress: attacker.zcashRefundAddress } })],
  ['route', 'owner changed', 'FundingRequestConflict', () => open({ record: { owner: OTHER } })],
  ['route', 'nothing stored', 'FundingRequestConflict', () => open({ record: { fundingRequestDigest: null } })],
  ['route', 'route of the other direction', 'WrongFundingRoute', () => open({ record: { route: { kind: 'DIRECT_TOKEN' } } })],
  ['route', 'quote returns ZEC elsewhere', 'QuoteMismatch', () => open({ quote: { refundAddress: attacker.zcashRefundAddress } })],
  ['route', 'variable output', 'QuoteMismatch', () => open({ quote: { swapType: 'EXACT_INPUT' } })],
  ['route', 'other amount', 'QuoteMismatch', () => open({ quote: { amountOut: '1' } })],
  ['route', 'other token', 'QuoteMismatch', () => open({ quote: { destinationToken: OTHER } })],
  ['route', 'other chain', 'QuoteMismatch', () => open({ quote: { destinationChainId: '56' } })],
  ['route', 'no ZEC amount', 'QuoteMismatch', () => open({ quote: { zecAmountZatoshis: '0' } })],
  ['route', 'deposit address is not a Zcash address', 'QuoteMismatch', () => open({ quote: { depositAddress: OTHER } })],
  ['refund destination', 'SELL refund to an address nobody approved', 'SellRefundNotRecipient', () => gate({ ...sell, refundTo: OTHER })],

  ['order use', 'executed on chain, whatever the service believes', 'AlreadyExecuted', () => open({ observed: { executedAt: 1n } })],
  ['order use', 'execution record unreadable', 'AlreadyExecuted', () => open({ observed: { executedAt: undefined as never } })],
];

for (const [condition, name, code, input] of refusals) {
  test(`refused, ${condition}: ${name} -> ${code}`, () => {
    rejectsWith(code, () => authorizeFunding(input()));
  });
}

test('refused in every state except AWAITING_PAYMENT, so nobody is asked to pay twice', () => {
  for (const state of ORDER_STATES) {
    const run = () => authorizeFunding(open({ record: { state } }));
    if (state === 'AWAITING_PAYMENT') run();
    else rejectsWith('OrderNotAwaitingPayment', run);
  }
});

// ---------------------------------------------------------------- recovery

test('no refusal of the gate blocks the refund of money that was already sent', () => {
  let checked = 0;
  for (const [, name, , input] of refusals) {
    const { order } = input().record as { order: OrderV1 };
    const clock = { chainId: order.chainId, factory: order.factory, executed: false };
    let expiry: bigint;
    try {
      orderCommitment(order);
      expiry = BigInt(order.expiry);
    } catch {
      continue; // Not an order: it has no address, so nobody could have paid it.
    }
    assert.equal(assertRefundable(order, { ...clock, now: expiry + 1n }), order.refundTo, name);
    checked += 1;
  }
  assert.equal(checked, refusals.length - 3);
});

test('money sent before the gate closed can still execute or be refunded', () => {
  authorizeFunding(gate(buy));
  // The customer pays. Then the protocol pauses, the roots go and the verifier fails.
  const closed = open({
    observed: {
      paused: true,
      verification: null,
      isPolicyAuthorized: () => false,
      credentialRootAcceptedUntil: () => 0n,
    },
  });
  assert.throws(() => authorizeFunding(closed));
  const clock = { chainId: buy.chainId, factory: buy.factory, executed: false };
  assertExecutable(buy, { ...clock, now: NOW });
  assert.equal(assertRefundable(buy, { ...clock, now: BigInt(buy.expiry) + 1n }), buy.refundTo);
});

test('every state that can hold money has a way to a refund', () => {
  for (const state of ['AWAITING_PAYMENT', 'PAYMENT_DETECTED', 'CONVERSION_PENDING', 'FUNDED', 'EXECUTION_PENDING'] as const) {
    assert.equal(ORDER_TRANSITIONS[state].REFUND_REQUIRED, 'REFUND_PENDING', state);
  }
  for (const state of ['EXPIRED', 'REFUNDED', 'FAILED'] as const) {
    assert.equal(ORDER_TRANSITIONS[state].LATE_FUNDS_DETECTED, 'REFUND_PENDING', state);
  }
});

// --------------------------------------------------------------- API output

const ORDER_ADDRESS = predictOrderAddress(buy, INIT_CODE_HASH);
const stored = (state: OrderState, patch: Partial<LiveOrderRecord> = {}): LiveOrderRecord => ({
  orderId: 'x',
  schema: 'zwa.order.v1',
  order: buy,
  orderCommitment: orderCommitment(buy),
  fundingRequestDigest: fundingRequestDigest(buy, OWNER, ZEC),
  state,
  eligibility: { status: 'PRECHECK_PASSED', rejectionCode: null, proofRevision: 1 },
  timeline: [{ state, at: 5 }],
  orderAddress: ORDER_ADDRESS,
  execution: null,
  refund: null,
  receipt: null,
  ...patch,
});
const dataOf = (response: ReturnType<typeof liveOrderResponse>) => response.data;

test('a response shows a payment instruction only with an authorization', () => {
  const authorization = authorizeFunding(gate(buy));
  const paid = liveOrderResponse(stored('AWAITING_PAYMENT'), authorization, false, NOW);
  assert.equal(paid.canFund, true);
  assert.deepEqual(dataOf(paid).funding, authorization.instruction);
  assert.equal(dataOf(paid).predictedOrderAddress, ORDER_ADDRESS);

  const waiting = () => liveOrderResponse(stored('AWAITING_PAYMENT'), null, false, NOW);
  assert.doesNotThrow(waiting, 'a refused order is an ordinary response');
  const refused = waiting();
  assert.equal(refused.canFund, false);
  assert.equal(dataOf(refused).funding, null);
  assert.equal(dataOf(refused).predictedOrderAddress, null, 'the address alone can be paid');
});

test('an authorization works once, for its own order, and cannot be copied or invented', () => {
  const id = orderCommitment(buy);
  const used = authorizeFunding(gate(buy));
  assert.equal(consumeFundingAuthorization(used, id, NOW), used);
  rejectsWith('FundingNotAuthorized', () => consumeFundingAuthorization(used, id, NOW));
  rejectsWith('FundingNotAuthorized', () => liveOrderResponse(stored('AWAITING_PAYMENT'), used, false, NOW));

  const fresh = authorizeFunding(gate(buy));
  for (const copy of [{ ...fresh }, structuredClone(fresh), Object.create(fresh)]) {
    rejectsWith('FundingNotAuthorized', () =>
      liveOrderResponse(stored('AWAITING_PAYMENT'), copy as FundingAuthorization, false, NOW),
    );
  }
  rejectsWith('FundingNotAuthorized', () => consumeFundingAuthorization(fresh, orderCommitment(sell), NOW));
  assert.throws(() => {
    (authorizeFunding(gate(buy)).instruction as { depositAddress: string }).depositAddress = 'u1evil';
  }, TypeError);
});

test('an authorization cannot be kept and shown later', () => {
  const at = (now: bigint) => () =>
    liveOrderResponse(stored('AWAITING_PAYMENT'), authorizeFunding(gate(buy)), false, now);
  assert.equal(at(NOW + 60n)().canFund, true);
  rejectsWith('FundingNotAuthorized', at(NOW + 61n));
  rejectsWith('FundingNotAuthorized', at(NOW - 1n));
});

test('an authorization cannot be shown on an order that is past payment', () => {
  assert.throws(() => liveOrderResponse(stored('FUNDED'), authorizeFunding(gate(buy)), false, NOW));
  assert.throws(() =>
    liveOrderResponse(
      stored('AWAITING_PAYMENT', {
        eligibility: { status: 'REPLACEMENT_REQUIRED', rejectionCode: null, proofRevision: 1 },
      }),
      authorizeFunding(gate(buy)),
      false,
      NOW,
    ),
  );
});

test('recovery is shown without any authorization', () => {
  const refund = { leg: 'ORDER_BNB', amount: '1', transactionReference: null, finalized: false } as const;
  const response = liveOrderResponse(stored('REFUND_PENDING', { refund }), null, false, NOW);
  assert.equal(response.canFund, false);
  assert.equal(dataOf(response).funding, null);
  assert.equal(dataOf(response).predictedOrderAddress, ORDER_ADDRESS, 'where the money is');
  assert.deepEqual(dataOf(response).refund, refund);
});
