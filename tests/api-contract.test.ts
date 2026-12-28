/** LIVE responses must not contradict themselves. No live service exists yet. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createOrderRequestSchema,
  creditEligibilityResponseSchema,
  errorResponseSchema,
  fundingRequestDigest,
  LIVE_WAIVERS_ENABLED,
  liveCreditEligibilitySchema,
  liveMarketSchema,
  loanQuoteResponseSchema,
  loanResponseSchema,
  loanTermsHash,
  marketsResponseSchema,
  orderCommitment,
  orderContradictions,
  orderResponseSchema,
  ORDER_STATES,
} from '@zwa/shared';
import type { OrderState } from '@zwa/shared';
import { loadVectors } from './helpers.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const [{ order: buy }, { order: sell }] = loadVectors('order-v1.json').valid;
const hash = (byte: string) => `0x${byte.repeat(32)}`;
const OWNER = `0x${'0a'.repeat(20)}` as const;
const ADDRESS = `0x${'0d'.repeat(20)}`;
const ZEC = { kind: 'ZEC_1CLICK', zcashRefundAddress: 'u1fixtureonlynotarealaddress' };

const zecFunding = {
  provider: 'NEAR_INTENTS_1CLICK',
  swapType: 'EXACT_OUTPUT',
  depositAddress: 't1fixtureonly',
  zecAmountZatoshis: '1',
  quoteExpiresAt: 1,
};
const tokenFunding = {
  provider: 'DIRECT_TOKEN_TRANSFER',
  token: sell.tokenIn,
  depositAddress: ADDRESS,
  amount: sell.exactInput,
};
const execution = { transactionHash: hash('e1'), blockNumber: '10', finalized: true };
const receipt = {
  transactionHash: hash('e1'),
  finalizedBlock: '10',
  recipient: buy.recipient,
  tokenOut: buy.tokenOut,
  receivedAmount: buy.minOutput,
  protocolFee: buy.maxFee,
};
const refund = { leg: 'ORDER_BNB', amount: '1', transactionReference: hash('f1'), finalized: true };

/** A consistent LIVE view of a BUY in each state. */
function view(state: OrderState, patch: Loose = {}): Loose {
  const payable = state === 'AWAITING_PAYMENT';
  const proven =
    payable ||
    ['PAYMENT_DETECTED', 'CONVERSION_PENDING', 'FUNDED', 'EXECUTION_PENDING', 'COMPLETED'].includes(state);
  return {
    orderId: 'x',
    schema: 'zwa.order.v1',
    order: buy,
    orderCommitment: orderCommitment(buy),
    fundingRequestDigest: fundingRequestDigest(buy, OWNER, ZEC),
    state,
    eligibility: proven
      ? { status: 'PRECHECK_PASSED', rejectionCode: null, proofRevision: 1 }
      : { status: 'NOT_SUBMITTED', rejectionCode: null, proofRevision: 0 },
    timeline: [{ state, at: 5 }],
    predictedOrderAddress: state === 'AWAITING_ELIGIBILITY' ? null : ADDRESS,
    funding: payable ? zecFunding : null,
    execution:
      state === 'COMPLETED'
        ? execution
        : state === 'EXECUTION_PENDING'
          ? { ...execution, finalized: false }
          : null,
    refund:
      state === 'REFUNDED'
        ? refund
        : state === 'REFUND_PENDING'
          ? { ...refund, transactionReference: null, finalized: false }
          : null,
    receipt: state === 'COMPLETED' ? receipt : null,
    ...patch,
  };
}
const accepted = (data: Loose, flags: Loose = {}) =>
  orderResponseSchema.safeParse({
    mode: 'LIVE',
    canFund: data.funding !== null,
    canExecute: false,
    ...flags,
    data,
  }).success;

test('a consistent LIVE view exists for every state', () => {
  for (const state of ORDER_STATES) {
    assert.deepEqual(orderContradictions(view(state)), [], state);
    assert.equal(accepted(view(state)), true, state);
  }
});

const REVISED = { status: 'REPLACEMENT_REQUIRED', rejectionCode: null, proofRevision: 2 };
const REJECTED = { status: 'REJECTED', rejectionCode: 'BAD_PROOF', proofRevision: 1 };
const contradictions: [string, string, OrderState, Loose][] = [
  ['completed without execution', 'execution belongs to', 'COMPLETED', { execution: null }],
  ['completed without a receipt', 'a receipt belongs to', 'COMPLETED', { receipt: null }],
  ['completed on an unfinalized execution', 'requires a finalized execution', 'COMPLETED', { execution: { ...execution, finalized: false } }],
  ['receipt of another transaction', 'receipt of another transaction', 'COMPLETED', { receipt: { ...receipt, transactionHash: hash('e2') } }],
  ['receipt of another block', 'receipt of another block', 'COMPLETED', { receipt: { ...receipt, finalizedBlock: '11' } }],
  ['receipt for another recipient', 'receipt for another recipient', 'COMPLETED', { receipt: { ...receipt, recipient: OWNER } }],
  ['receipt for another token', 'receipt for another token', 'COMPLETED', { receipt: { ...receipt, tokenOut: OWNER } }],
  ['received less than the minimum', 'received below minOutput', 'COMPLETED', { receipt: { ...receipt, receivedAmount: '1' } }],
  ['fee above the ceiling', 'fee above maxFee', 'COMPLETED', { receipt: { ...receipt, protocolFee: buy.exactInput } }],
  ['receipt before completion', 'a receipt belongs to', 'FUNDED', { receipt }],
  ['execution before it was submitted', 'execution belongs to', 'FUNDED', { execution }],
  ['final execution still pending', 'a finalized execution must advance', 'EXECUTION_PENDING', { execution }],
  ['rejected proof with funding shown', 'requires an accepted proof', 'AWAITING_PAYMENT', { eligibility: REJECTED }],
  ['rejected proof while funded', 'requires an accepted proof', 'FUNDED', { eligibility: REJECTED }],
  ['funding before eligibility', 'funding is shown only while', 'AWAITING_ELIGIBILITY', { funding: zecFunding }],
  ['payment requested while the proof is stale', 'funding is shown only while', 'AWAITING_PAYMENT', { eligibility: REVISED }],
  ['payment requested again after a deposit', 'funding is shown only while', 'PAYMENT_DETECTED', { funding: zecFunding }],
  ['payment requested during the conversion', 'funding is shown only while', 'CONVERSION_PENDING', { funding: zecFunding }],
  ['payment requested during a conversion that needs a new proof', 'funding is shown only while', 'CONVERSION_PENDING', { funding: zecFunding, eligibility: REVISED }],
  ['order address shown before eligibility', 'shows its address only with', 'AWAITING_ELIGIBILITY', { predictedOrderAddress: ADDRESS }],
  ['order address shown although funding was refused', 'shows its address only with', 'AWAITING_PAYMENT', { funding: null }],
  ['funding shown after expiry', 'funding is shown only while', 'EXPIRED', { funding: zecFunding }],
  ['funding without an order address', 'funding requires the order address', 'AWAITING_PAYMENT', { predictedOrderAddress: null }],
  ['direct transfer on a BUY', 'a BUY is not funded by a direct transfer', 'AWAITING_PAYMENT', { funding: { ...tokenFunding, token: buy.tokenIn, amount: buy.exactInput } }],
  ['rejection without a code', 'a rejection code belongs to', 'AWAITING_ELIGIBILITY', { eligibility: { ...REJECTED, rejectionCode: null } }],
  ['code without a rejection', 'a rejection code belongs to', 'FUNDED', { eligibility: { status: 'PRECHECK_PASSED', rejectionCode: 'X', proofRevision: 1 } }],
  ['accepted proof that did not advance', 'an accepted proof must advance', 'AWAITING_ELIGIBILITY', { eligibility: { status: 'PRECHECK_PASSED', rejectionCode: null, proofRevision: 1 } }],
  ['revision without a submission', 'proofRevision disagrees', 'AWAITING_ELIGIBILITY', { eligibility: { status: 'NOT_SUBMITTED', rejectionCode: null, proofRevision: 1 } }],
  ['fixture eligibility', 'fixture eligibility in a live', 'FUNDED', { eligibility: { status: 'NOT_VERIFIED_FIXTURE', rejectionCode: null, proofRevision: 1 } }],
  ['commitment of another order', 'is not the hash of order', 'FUNDED', { orderCommitment: hash('01') }],
  ['no funding request', 'needs a funding request', 'FUNDED', { fundingRequestDigest: null }],
  ['timeline ending elsewhere', 'timeline must end in', 'FUNDED', { timeline: [{ state: 'EXPIRED', at: 1 }] }],
  ['empty timeline', 'timeline must end in', 'FUNDED', { timeline: [] }],
  ['timeline going backwards', 'must not go backwards', 'FUNDED', { timeline: [{ state: 'AWAITING_PAYMENT', at: 9 }, { state: 'FUNDED', at: 8 }] }],
  ['refund on an active order', 'no refund in FUNDED', 'FUNDED', { refund }],
  ['refunded without a refund', 'REFUNDED requires a finalized', 'REFUNDED', { refund: null }],
  ['refunded but not final', 'REFUNDED requires a finalized', 'REFUNDED', { refund: { ...refund, finalized: false } }],
  ['final refund still pending', 'a finalized refund must advance', 'REFUND_PENDING', { refund }],
  ['final refund without a reference', 'a final refund has a reference', 'COMPLETED', { refund: { ...refund, transactionReference: null } }],
];
for (const [name, rule, state, patch] of contradictions) {
  test(`LIVE contradiction is refused: ${name}`, () => {
    const found = orderContradictions(view(state, patch));
    assert.ok(found.some((message) => message.includes(rule)), `${rule} not in ${found.join('; ')}`);
    assert.equal(accepted(view(state, patch)), false);
  });
}

test('canFund and canExecute follow from the state', () => {
  for (const state of ORDER_STATES) {
    assert.equal(accepted(view(state), { canFund: true }), state === 'AWAITING_PAYMENT', state);
    assert.equal(accepted(view(state), { canFund: false }), state !== 'AWAITING_PAYMENT', state);
    assert.equal(accepted(view(state), { canExecute: true }), state === 'FUNDED', state);
  }
  const waiting = view('FUNDED', { eligibility: REVISED });
  assert.equal(accepted(waiting), true, 'a funded order may wait for a new proof');
  assert.equal(accepted(waiting, { canExecute: true }), false);
});

test('an order may wait for payment while the gate refuses', () => {
  const refused = view('AWAITING_PAYMENT', { funding: null, predictedOrderAddress: null });
  assert.equal(accepted(refused), true);
  assert.equal(accepted(refused, { canFund: true }), false);
  assert.equal(accepted({ ...refused, eligibility: REVISED }), true);
});

test('no other LIVE response can claim that something can be funded', () => {
  const error = { mode: 'LIVE', canExecute: false, error: { code: 'X', message: 'x' } };
  assert.equal(errorResponseSchema.safeParse({ ...error, canFund: false }).success, true);
  assert.equal(errorResponseSchema.safeParse({ ...error, canFund: true }).success, false);
  const markets = { mode: 'LIVE', canExecute: false, data: { markets: [] } };
  assert.equal(marketsResponseSchema.safeParse({ ...markets, canFund: false }).success, true);
  assert.equal(marketsResponseSchema.safeParse({ ...markets, canFund: true }).success, false);
});

test('a surplus refund may accompany a completed order', () => {
  assert.equal(accepted(view('COMPLETED', { refund })), true);
});

const sellView = (state: OrderState, patch: Loose = {}): Loose => ({
  ...view(state),
  order: sell,
  orderCommitment: orderCommitment(sell),
  fundingRequestDigest: fundingRequestDigest(sell, OWNER, { kind: 'DIRECT_TOKEN' }),
  ...patch,
});

test('L7: a SELL is funded by a direct transfer and refunded on BNB Chain only', () => {
  assert.equal(accepted(sellView('AWAITING_PAYMENT', { funding: tokenFunding })), true);
  for (const patch of [
    { token: sell.tokenOut },
    { amount: '1' },
    { depositAddress: OWNER },
  ]) {
    const funding = { ...tokenFunding, ...patch };
    assert.equal(accepted(sellView('AWAITING_PAYMENT', { funding })), false);
  }
  assert.equal(accepted(sellView('AWAITING_PAYMENT', { funding: zecFunding })), false);
  assert.equal(accepted(sellView('REFUNDED')), true);
  const upstream = { ...refund, leg: 'ORIGIN_ZEC' };
  assert.equal(accepted(view('REFUNDED', { refund: upstream })), true);
  assert.equal(accepted(sellView('REFUNDED', { refund: upstream })), false);
});

test('L7: the create request ties the route to the direction', () => {
  const body = (order: Loose, funding: Loose) =>
    createOrderRequestSchema.safeParse({ schema: 'zwa.order.v1', order, owner: OWNER, funding }).success;
  assert.equal(body(buy, ZEC), true);
  assert.equal(body(sell, { kind: 'DIRECT_TOKEN' }), true);
  assert.equal(body(sell, ZEC), false);
  assert.equal(body(buy, { kind: 'DIRECT_TOKEN' }), false);
  assert.equal(body(sell, { kind: 'DIRECT_TOKEN', zcashRefundAddress: 'u1x' }), false);
});

// ---------------------------------------------------------------- markets

const market = {
  id: 'm',
  category: 'TOKENIZED_STOCK',
  symbol: 'X',
  displayName: 'X',
  chainId: '97',
  token: ADDRESS,
  tokenDecimals: 18,
  settlementSymbol: 'USDT',
  settlementDecimals: 18,
  directions: ['BUY', 'SELL'],
  tradeFeeBps: 20,
  status: 'OPEN',
  available: true,
  disabledReason: null,
  borrowEligible: true,
  quote: null,
};

test('L4: a paused market can be shown, and cannot look open', () => {
  const ok = (patch: Loose) => liveMarketSchema.safeParse({ ...market, ...patch }).success;
  const paused = { status: 'PAUSED', available: false, disabledReason: 'x', borrowEligible: false };
  assert.equal(ok({}), true, JSON.stringify(liveMarketSchema.safeParse(market).error?.issues));
  assert.equal(ok(paused), true);
  assert.equal(ok({ status: 'PAUSED' }), false, 'paused, and otherwise shown as open');
  assert.equal(ok({ status: 'UNVERIFIED' }), false);
  assert.equal(ok({ ...paused, status: 'OPEN' }), false);
  assert.equal(ok({ ...paused, available: true }), false);
  assert.equal(ok({ ...paused, borrowEligible: true }), false);
  assert.equal(ok({ ...paused, disabledReason: null }), false);
  assert.equal(ok({ disabledReason: 'x' }), false);
  assert.equal(ok({ token: null }), false);
});

const check = {
  requestId: 'r',
  status: 'READY',
  eligible: true,
  waiverAvailable: true,
  standardBorrowingAvailable: true,
  borrowingDisabledReason: null,
};

test('L4: ordinary borrowing can be off for a market reason, and only for that', () => {
  const ok = (patch: Loose) =>
    creditEligibilityResponseSchema.safeParse({
      mode: 'LIVE',
      canFund: false,
      canExecute: false,
      data: { ...check, waiverAvailable: false, ...patch },
    }).success;
  assert.equal(ok({}), true);
  const paused = { standardBorrowingAvailable: false, borrowingDisabledReason: 'MARKET_PAUSED' };
  assert.equal(ok(paused), true);
  assert.equal(ok({ standardBorrowingAvailable: false }), false);
  assert.equal(ok({ borrowingDisabledReason: 'MARKET_PAUSED' }), false);
  assert.equal(ok({ ...paused, borrowingDisabledReason: 'NOT_ELIGIBLE' }), false);
});

test('no LIVE response can report a waiver while Group B is provisional', () => {
  assert.equal(LIVE_WAIVERS_ENABLED, false);
  const live = { mode: 'LIVE', canFund: false, canExecute: false };
  const credit = (waiverAvailable: boolean) =>
    creditEligibilityResponseSchema.safeParse({ ...live, data: { ...check, waiverAvailable } }).success;
  assert.equal(credit(false), true);
  assert.equal(credit(true), false);
  const loan = (waiverApplied: boolean) =>
    loanResponseSchema.safeParse({
      ...live,
      data: {
        loanId: 'x',
        state: 'OPEN',
        outstandingDebt: '1',
        collateralLocked: '1',
        protocolFeeCharged: '0',
        waiverApplied,
        unsignedCalls: [],
      },
    }).success;
  assert.equal(loan(false), true);
  assert.equal(loan(true), false);
});

test('the rules for a later LIVE waiver need a READY, positive result', () => {
  const ok = (patch: Loose) => liveCreditEligibilitySchema.safeParse({ ...check, ...patch }).success;
  for (const status of ['PENDING', 'EXPIRED', 'REVOKED', 'UNAVAILABLE']) {
    assert.equal(ok({ status, eligible: null }), false, status);
    assert.equal(ok({ status, eligible: true, waiverAvailable: false }), false, status);
    assert.equal(ok({ status, eligible: null, waiverAvailable: false }), true, status);
  }
  assert.equal(ok({ eligible: false }), false);
  assert.equal(ok({ eligible: false, waiverAvailable: false }), true);
  assert.equal(ok({ eligible: null, waiverAvailable: false }), false);
  assert.equal(ok({ score: 90 }), false, 'nothing but the result may be returned');
});

test('a loan quote must agree with its own terms', () => {
  const { terms } = loadVectors('credit-v2.json');
  const quote = {
    terms,
    loanTermsHash: loanTermsHash(terms),
    standard: {
      principalOwed: terms.principal,
      protocolFee: '1250000000000000000',
      netDisbursement: '248750000000000000000',
    },
    withWaiver: { principalOwed: terms.principal, protocolFee: '0', netDisbursement: terms.principal },
    marketRisk: { borrowRateBps: 500, loanToValueBps: 5_000, liquidationThresholdBps: 7_000 },
  };
  const ok = (patch: Loose) =>
    loanQuoteResponseSchema.safeParse({
      mode: 'LIVE',
      canFund: false,
      canExecute: false,
      data: { ...quote, ...patch },
    }).success;
  assert.equal(ok({}), true);
  assert.equal(ok({ loanTermsHash: hash('01') }), false);
  assert.equal(ok({ standard: { ...quote.standard, netDisbursement: terms.principal } }), false);
  // A fee taken off the debt instead of the disbursement.
  const reduced = { principalOwed: '248750000000000000000', protocolFee: '0', netDisbursement: '248750000000000000000' };
  assert.equal(ok({ standard: reduced }), false);
  assert.equal(ok({ withWaiver: quote.standard }), false);
});
