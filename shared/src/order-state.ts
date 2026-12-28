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
    EXPIRED_UNFUNDED: 'EXPIRED',
  },
  AWAITING_PAYMENT: {
    DEPOSIT_SEEN: 'PAYMENT_DETECTED',
    CONVERSION_STARTED: 'CONVERSION_PENDING',
    BNB_FUNDS_FINALIZED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
    EXPIRED_UNFUNDED: 'EXPIRED',
    // Polling can miss the statuses in between.
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  PAYMENT_DETECTED: {
    CONVERSION_STARTED: 'CONVERSION_PENDING',
    BNB_FUNDS_FINALIZED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  CONVERSION_PENDING: {
    BNB_FUNDS_FINALIZED: 'FUNDED',
    REFUND_REQUIRED: 'REFUND_PENDING',
    UNRECOVERABLE_ERROR: 'FAILED',
  },
  FUNDED: {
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
  EXPIRED: { LATE_FUNDS_DETECTED: 'REFUND_PENDING' },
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
