/**
 * Order lifecycle. The service owns this state; the chain and the 1Click API
 * are the evidence for it. A state may only change through `transition`.
 */
import { fail } from './errors.ts';

export const ORDER_STATES = [
  'AWAITING_ELIGIBILITY',
  'AWAITING_PAYMENT',
  'PAYMENT_DETECTED',
  'CONVERSION_PENDING',
  'FUNDED',
  'EXECUTION_PENDING',
  'COMPLETED',
  'EXPIRED',
  'REFUND_PENDING',
  'REFUNDED',
  'FAILED',
] as const;
export type OrderState = (typeof ORDER_STATES)[number];

export const ORDER_EVENTS = [
  /** The real verifier accepted the proof in a read-only call. */
  'ELIGIBILITY_ACCEPTED',
  /** The verifier accepted a new proof for the same commitment and recipient. */
  'PROOF_REPLACED',
  /** 1Click reports the ZEC deposit. */
  'DEPOSIT_SEEN',
  /** 1Click is converting. */
  'CONVERSION_STARTED',
  /** The order address holds at least exactInput of tokenIn, at finality. */
  'BNB_FUNDS_FINALIZED',
  /** The settlement transaction was submitted. */
  'EXECUTION_SUBMITTED',
  /** The settlement transaction reverted or was dropped before expiry. */
  'EXECUTION_REVERTED',
  /** The settlement event is final and the recipient's balance change was checked. */
  'EXECUTION_FINALIZED',
  /** now > expiry with no funds at any stage. */
  'EXPIRED_UNFUNDED',
  /** Funds exist and the order can no longer complete. */
  'REFUND_REQUIRED',
  /** Funds arrived after the order had already settled into a resting state. */
  'LATE_FUNDS_DETECTED',
  /** The refund is final on the chain where it was paid. */
  'REFUND_FINALIZED',
  /** Automatic progress is impossible; an operator must investigate. */
  'UNRECOVERABLE_ERROR',
] as const;
export type OrderEvent = (typeof ORDER_EVENTS)[number];

export const ORDER_TRANSITIONS: Readonly<
  Record<OrderState, Readonly<Partial<Record<OrderEvent, OrderState>>>>
> = {
  AWAITING_ELIGIBILITY: {
    ELIGIBILITY_ACCEPTED: 'AWAITING_PAYMENT',
    // Anyone can compute the address and send tokens to it before a proof exists.
    REFUND_REQUIRED: 'REFUND_PENDING',
    EXPIRED_UNFUNDED: 'EXPIRED',
  },
  AWAITING_PAYMENT: {
    PROOF_REPLACED: 'AWAITING_PAYMENT',
    DEPOSIT_SEEN: 'PAYMENT_DETECTED',
    CONVERSION_STARTED: 'CONVERSION_PENDING',
    BNB_FUNDS_FINALIZED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
    EXPIRED_UNFUNDED: 'EXPIRED',
    // Polling can miss the statuses in between.
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  PAYMENT_DETECTED: {
    PROOF_REPLACED: 'PAYMENT_DETECTED',
    CONVERSION_STARTED: 'CONVERSION_PENDING',
    BNB_FUNDS_FINALIZED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  CONVERSION_PENDING: {
    PROOF_REPLACED: 'CONVERSION_PENDING',
    BNB_FUNDS_FINALIZED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  FUNDED: {
    // The way out after a root rotation: same order, same recipient, new proof.
    PROOF_REPLACED: 'FUNDED',
    EXECUTION_SUBMITTED: 'EXECUTION_PENDING',
    REFUND_REQUIRED: 'REFUND_PENDING',
  },
  EXECUTION_PENDING: {
    EXECUTION_FINALIZED: 'COMPLETED',
    EXECUTION_REVERTED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
  },
  // Surplus or late funds after completion are refunded without reopening the order.
  COMPLETED: {},
  EXPIRED: { LATE_FUNDS_DETECTED: 'REFUND_PENDING', UNRECOVERABLE_ERROR: 'FAILED' },
  REFUND_PENDING: {
    REFUND_FINALIZED: 'REFUNDED',
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  REFUNDED: { LATE_FUNDS_DETECTED: 'REFUND_PENDING' },
  FAILED: { LATE_FUNDS_DETECTED: 'REFUND_PENDING' },
};

export function transition(state: OrderState, event: OrderEvent): OrderState {
  const next = ORDER_TRANSITIONS[state][event];
  return next ?? fail('IllegalTransition', `${state} + ${event}`);
}

/** Statuses from GET /v0/status, 1Click OpenAPI 0.1.10. */
export const ONE_CLICK_STATUSES = [
  'KNOWN_DEPOSIT_TX',
  'PENDING_DEPOSIT',
  'INCOMPLETE_DEPOSIT',
  'PROCESSING',
  'SUCCESS',
  'REFUNDED',
  'FAILED',
] as const;
export type OneClickStatus = (typeof ONE_CLICK_STATUSES)[number];

/**
 * What a 1Click status permits us to conclude. SUCCESS yields no event: the
 * order is funded only when the BNB Chain balance itself is final.
 */
export function oneClickStatusToEvent(status: OneClickStatus): OrderEvent | null {
  switch (status) {
    case 'PENDING_DEPOSIT':
    case 'INCOMPLETE_DEPOSIT':
    case 'SUCCESS':
      return null;
    case 'KNOWN_DEPOSIT_TX':
      return 'DEPOSIT_SEEN';
    case 'PROCESSING':
      return 'CONVERSION_STARTED';
    case 'REFUNDED':
      return 'REFUND_REQUIRED';
    case 'FAILED':
      return 'UNRECOVERABLE_ERROR';
    default:
      return fail('UnknownOneClickStatus', String(status));
  }
}

export type ProviderUpdate =
  /** Apply this event with `transition`. */
  | { kind: 'APPLY'; event: OrderEvent }
  /** Nothing new, or an old status that arrived after the order moved on. */
  | { kind: 'IGNORE' }
  /** Money moved for an order that is already complete. Refund it separately. */
  | { kind: 'SURPLUS_AFTER_COMPLETION' }
  /** No quote exists in this state, so the status cannot belong to this order. */
  | { kind: 'UNEXPECTED' };

const ACTIVE_FUNDING: readonly OrderState[] = [
  'AWAITING_PAYMENT',
  'PAYMENT_DETECTED',
  'CONVERSION_PENDING',
];

/**
 * What a polled 1Click status means for an order in a given state. Total over
 * every state and status: a late or repeated status never throws, and money that
 * moves after expiry always leads to a refund.
 */
export function providerUpdate(state: OrderState, status: OneClickStatus): ProviderUpdate {
  const event = oneClickStatusToEvent(status);
  if (event === null) return { kind: 'IGNORE' };
  if (state === 'AWAITING_ELIGIBILITY') return { kind: 'UNEXPECTED' };
  if (state === 'COMPLETED') return { kind: 'SURPLUS_AFTER_COMPLETION' };
  if (ACTIVE_FUNDING.includes(state)) {
    return ORDER_TRANSITIONS[state][event] === undefined
      ? { kind: 'IGNORE' }
      : { kind: 'APPLY', event };
  }
  if (state === 'EXPIRED') {
    return {
      kind: 'APPLY',
      event: event === 'UNRECOVERABLE_ERROR' ? event : 'LATE_FUNDS_DETECTED',
    };
  }
  if (state === 'REFUND_PENDING' && event === 'UNRECOVERABLE_ERROR') {
    return { kind: 'APPLY', event };
  }
  // FUNDED and later rest on finalized BNB Chain evidence, not on 1Click. A new
  // deposit after a refund is detected from the chain balance.
  return { kind: 'IGNORE' };
}
