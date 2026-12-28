/**
 * Synthetic display data for frontend development.
 *
 * Nothing here is a price, a market, an address or an outcome that exists.
 */
import { keccakUtf8, ORDER_STATES, ORDER_V1_SCHEMA, orderCommitment, transition } from '@zwa/shared';
import type { FixtureOrderView, Hex, Market, OrderEvent, OrderState, OrderV1 } from '@zwa/shared';

const address = (byte: string): Hex => `0x${byte.repeat(20)}`;
const ONE = 10n ** 18n;

/** Clock of the sample orders. Orders you create use the real clock instead. */
export const FIXTURE_TIME = 1_799_990_000;
export const FIXTURE_LENDER = address('1e');
export const FIXTURE_SETTLEMENT_TOKEN = address('a1');
export const FIXTURE_ASSET_TOKEN = address('b2');

const DISABLED = 'Synthetic fixture: no market has been verified yet (V01 pending).';

export const FIXTURE_MARKETS = [
  {
    id: 'fixture-stock',
    category: 'TOKENIZED_STOCK',
    symbol: 'FIXTURE-STOCK',
    displayName: 'Fixture tokenized stock',
    chainId: '97',
    token: null,
    tokenDecimals: null,
    settlementSymbol: 'USDT',
    settlementDecimals: 18,
    directions: ['BUY', 'SELL'],
    tradeFeeBps: 20,
    status: 'UNVERIFIED',
    available: false,
    disabledReason: DISABLED,
    borrowEligible: false,
    quote: {
      direction: 'BUY',
      exactInput: (100n * ONE).toString(),
      minOutput: (ONE / 2n).toString(),
      quotedAt: FIXTURE_TIME,
      expiresAt: FIXTURE_TIME + 60,
    },
  },
  {
    id: 'fixture-gold',
    category: 'TOKENIZED_GOLD',
    symbol: 'FIXTURE-GOLD',
    displayName: 'Fixture tokenized gold',
    chainId: '97',
    token: null,
    tokenDecimals: null,
    settlementSymbol: 'USDT',
    settlementDecimals: 18,
    directions: ['BUY', 'SELL'],
    tradeFeeBps: 20,
    status: 'UNVERIFIED',
    available: false,
    disabledReason: DISABLED,
    borrowEligible: false,
    quote: null,
  },
] satisfies Market[];

export const FIXTURE_ORDER: OrderV1 = {
  chainId: '97',
  factory: address('fa'),
  direction: '0',
  tokenIn: FIXTURE_SETTLEMENT_TOKEN,
  tokenOut: FIXTURE_ASSET_TOKEN,
  exactInput: (100n * ONE).toString(),
  minOutput: (ONE / 2n).toString(),
  maxFee: (ONE / 5n).toString(),
  recipient: address('c3'),
  refundTo: address('d4'),
  expiry: '1800000000',
  nonce: `0x${'10'.repeat(32)}`,
  policyRoot: '123',
  policyVersion: '1',
};

/** Events that lead a fixture order to each state, so every timeline is a legal path. */
const PATHS: Record<OrderState, OrderEvent[]> = {
  AWAITING_ELIGIBILITY: [],
  AWAITING_PAYMENT: ['ELIGIBILITY_ACCEPTED'],
  PAYMENT_DETECTED: ['ELIGIBILITY_ACCEPTED', 'DEPOSIT_SEEN'],
  CONVERSION_PENDING: ['ELIGIBILITY_ACCEPTED', 'DEPOSIT_SEEN', 'CONVERSION_STARTED'],
  FUNDED: ['ELIGIBILITY_ACCEPTED', 'DEPOSIT_SEEN', 'CONVERSION_STARTED', 'BNB_FUNDS_FINALIZED'],
  EXECUTION_PENDING: [
    'ELIGIBILITY_ACCEPTED',
    'DEPOSIT_SEEN',
    'CONVERSION_STARTED',
    'BNB_FUNDS_FINALIZED',
    'EXECUTION_SUBMITTED',
  ],
  COMPLETED: [
    'ELIGIBILITY_ACCEPTED',
    'DEPOSIT_SEEN',
    'CONVERSION_STARTED',
    'BNB_FUNDS_FINALIZED',
    'EXECUTION_SUBMITTED',
    'EXECUTION_FINALIZED',
  ],
  EXPIRED: ['ELIGIBILITY_ACCEPTED', 'EXPIRED_UNFUNDED'],
  REFUND_PENDING: [
    'ELIGIBILITY_ACCEPTED',
    'DEPOSIT_SEEN',
    'CONVERSION_STARTED',
    'BNB_FUNDS_FINALIZED',
    'REFUND_REQUIRED',
  ],
  REFUNDED: [
    'ELIGIBILITY_ACCEPTED',
    'DEPOSIT_SEEN',
    'CONVERSION_STARTED',
    'BNB_FUNDS_FINALIZED',
    'REFUND_REQUIRED',
    'REFUND_FINALIZED',
  ],
  FAILED: ['ELIGIBILITY_ACCEPTED', 'DEPOSIT_SEEN', 'UNRECOVERABLE_ERROR'],
};

export function fixtureOrderId(state: OrderState): string {
  return `fixture-${state.toLowerCase().replaceAll('_', '-')}`;
}

export function fixtureOrderView(
  orderId: string,
  order: OrderV1,
  events: OrderEvent[],
  proofRevision: number,
): FixtureOrderView {
  let state: OrderState = 'AWAITING_ELIGIBILITY';
  const timeline: FixtureOrderView['timeline'] = [{ state, at: FIXTURE_TIME }];
  events.forEach((event, i) => {
    state = transition(state, event);
    timeline.push({ state, at: FIXTURE_TIME + (i + 1) * 60 });
  });
  return {
    orderId,
    schema: ORDER_V1_SCHEMA,
    order,
    orderCommitment: orderCommitment(order),
    fundingRequestDigest: null,
    state,
    // Never PRECHECK_PASSED: no verifier exists, so nothing here was verified.
    eligibility: {
      status: proofRevision > 0 ? 'NOT_VERIFIED_FIXTURE' : 'NOT_SUBMITTED',
      rejectionCode: null,
      proofRevision,
    },
    timeline,
    predictedOrderAddress: null,
    funding: null,
    execution: null,
    refund: null,
    receipt: null,
  };
}

/** One sample order per lifecycle state. */
export function sampleOrders(): FixtureOrderView[] {
  return ORDER_STATES.map((state) =>
    fixtureOrderView(
      fixtureOrderId(state),
      { ...FIXTURE_ORDER, nonce: keccakUtf8(`zwa-fixture-order-${state}`) },
      PATHS[state],
      PATHS[state].length > 0 ? 1 : 0,
    ),
  );
}
