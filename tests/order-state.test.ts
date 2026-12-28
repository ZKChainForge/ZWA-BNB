import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ONE_CLICK_STATUSES,
  oneClickStatusToEvent,
  ORDER_EVENTS,
  ORDER_STATES,
  ORDER_TRANSITIONS,
  transition,
} from '@zwa/shared';
import type { OrderEvent, OrderState } from '@zwa/shared';
import { rejectsWith } from './helpers.ts';

const run = (...events: OrderEvent[]) =>
  events.reduce<OrderState>(transition, 'AWAITING_ELIGIBILITY');

test('covers the eleven required states', () => {
  assert.equal(ORDER_STATES.length, 11);
  assert.deepEqual(Object.keys(ORDER_TRANSITIONS), [...ORDER_STATES]);
});

test('happy path reaches COMPLETED', () => {
  assert.equal(
    run(
      'ELIGIBILITY_ACCEPTED',
      'DEPOSIT_SEEN',
      'CONVERSION_STARTED',
      'BNB_FUNDS_FINALIZED',
      'EXECUTION_SUBMITTED',
      'EXECUTION_FINALIZED',
    ),
    'COMPLETED',
  );
});

test('every state is reachable, and every state except COMPLETED has an exit', () => {
  const reached = new Set<OrderState>(['AWAITING_ELIGIBILITY']);
  for (let i = 0; i < ORDER_STATES.length; i += 1) {
    for (const s of [...reached]) {
      for (const next of Object.values(ORDER_TRANSITIONS[s])) reached.add(next);
    }
  }
  assert.equal(reached.size, ORDER_STATES.length);
  for (const s of ORDER_STATES) {
    assert.equal(Object.keys(ORDER_TRANSITIONS[s]).length === 0, s === 'COMPLETED', s);
  }
});

test('payment is impossible before eligibility, execution before final funds', () => {
  for (const state of ORDER_STATES) {
    const next = Object.entries(ORDER_TRANSITIONS[state]);
    for (const [event, target] of next) {
      if (target === 'AWAITING_PAYMENT') assert.equal(state, 'AWAITING_ELIGIBILITY');
      if (target === 'EXECUTION_PENDING') assert.equal(state, 'FUNDED');
      if (target === 'COMPLETED') assert.equal(state, 'EXECUTION_PENDING');
      if (target === 'REFUNDED') assert.equal(state, 'REFUND_PENDING');
      if (target === 'FUNDED') {
        assert.ok(event === 'BNB_FUNDS_FINALIZED' || event === 'EXECUTION_REVERTED');
      }
    }
  }
});

test('any state that may hold funds can reach a refund', () => {
  for (const s of ['PAYMENT_DETECTED', 'CONVERSION_PENDING', 'FUNDED', 'EXECUTION_PENDING'] as const)
    assert.equal(transition(s, 'REFUND_REQUIRED'), 'REFUND_PENDING');
  for (const s of ['EXPIRED', 'REFUNDED', 'FAILED'] as const)
    assert.equal(transition(s, 'LATE_FUNDS_DETECTED'), 'REFUND_PENDING');
});

test('every undefined transition throws', () => {
  let illegal = 0;
  for (const state of ORDER_STATES) {
    for (const event of ORDER_EVENTS) {
      if (ORDER_TRANSITIONS[state][event] !== undefined) continue;
      rejectsWith('IllegalTransition', () => transition(state, event));
      illegal += 1;
    }
  }
  assert.ok(illegal > 100);
});

test('a poll that skipped intermediate 1Click statuses is still handled', () => {
  for (const state of ['AWAITING_PAYMENT', 'PAYMENT_DETECTED'] as const) {
    for (const status of ONE_CLICK_STATUSES) {
      const event = oneClickStatusToEvent(status);
      if (event === null || event === 'DEPOSIT_SEEN') continue;
      assert.doesNotThrow(() => transition(state, event), `${state} + ${status}`);
    }
  }
});

test('a 1Click SUCCESS never marks an order funded by itself', () => {
  assert.equal(oneClickStatusToEvent('SUCCESS'), null);
  for (const status of ONE_CLICK_STATUSES) {
    assert.notEqual(oneClickStatusToEvent(status), 'BNB_FUNDS_FINALIZED');
  }
  rejectsWith('UnknownOneClickStatus', () => oneClickStatusToEvent('DONE' as never));
});
