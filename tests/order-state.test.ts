import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ONE_CLICK_STATUSES,
  oneClickStatusToEvent,
  ORDER_EVENTS,
  ORDER_STATES,
  ORDER_TRANSITIONS,
  PROOF_REPLACEMENT_STATES,
  providerUpdate,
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
      if (event === 'PROOF_REPLACED') {
        assert.equal(target, state, 'a new proof must not move the order');
        continue;
      }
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

test('a proof can be replaced in exactly the states that may still execute', () => {
  const states = ORDER_STATES.filter((s) => ORDER_TRANSITIONS[s].PROOF_REPLACED !== undefined);
  assert.deepEqual(states, [...PROOF_REPLACEMENT_STATES]);
  assert.ok(states.includes('FUNDED'));
});

test('every 1Click status is safe in every state, however late it arrives', () => {
  for (const state of ORDER_STATES) {
    for (const status of ONE_CLICK_STATUSES) {
      const update = providerUpdate(state, status);
      if (update.kind !== 'APPLY') continue;
      const next = transition(state, update.event);
      // Late money must never bring an order back to life.
      if (['EXPIRED', 'REFUND_PENDING', 'REFUNDED', 'FAILED'].includes(state)) {
        assert.ok(['REFUND_PENDING', 'FAILED'].includes(next), `${state} + ${status}`);
      }
      assert.notEqual(next, 'COMPLETED');
      assert.notEqual(next, 'FUNDED');
    }
  }
});

test('an expired order that was paid late goes to a refund', () => {
  for (const status of ['KNOWN_DEPOSIT_TX', 'PROCESSING', 'REFUNDED'] as const) {
    assert.deepEqual(providerUpdate('EXPIRED', status), {
      kind: 'APPLY',
      event: 'LATE_FUNDS_DETECTED',
    });
  }
  assert.deepEqual(providerUpdate('EXPIRED', 'FAILED'), {
    kind: 'APPLY',
    event: 'UNRECOVERABLE_ERROR',
  });
});

test('a status that cannot belong to the order is reported and not applied', () => {
  assert.equal(providerUpdate('AWAITING_ELIGIBILITY', 'PROCESSING').kind, 'UNEXPECTED');
  assert.equal(providerUpdate('COMPLETED', 'KNOWN_DEPOSIT_TX').kind, 'SURPLUS_AFTER_COMPLETION');
  assert.equal(providerUpdate('FUNDED', 'PROCESSING').kind, 'IGNORE');
  assert.equal(providerUpdate('PAYMENT_DETECTED', 'KNOWN_DEPOSIT_TX').kind, 'IGNORE');
  rejectsWith('UnknownOneClickStatus', () => providerUpdate('EXPIRED', 'DONE' as never));
});

test('tokens sent to the address before a proof exists can be refunded', () => {
  assert.equal(transition('AWAITING_ELIGIBILITY', 'REFUND_REQUIRED'), 'REFUND_PENDING');
});
