import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertExecutable,
  assertIssuable,
  assertIssuableTerms,
  assertRefundable,
  MAX_ORDER_LIFETIME_SECONDS,
  MIN_ORDER_LIFETIME_SECONDS,
  orderCommitment,
} from '@zwa/shared';
import type { IssuanceContext } from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const vectors = loadVectors('order-policy-v1.json');
const expectCode = (code: string, run: () => unknown) =>
  code === '' ? void run() : rejectsWith(code, run);

test('lifetime limits match the vector file', () => {
  assert.equal(MAX_ORDER_LIFETIME_SECONDS, BigInt(vectors.maxLifetimeSeconds));
  assert.equal(MIN_ORDER_LIFETIME_SECONDS, BigInt(vectors.minLifetimeSeconds));
});

for (const c of vectors.issue) {
  test(`issue: ${c.name} -> ${c.error || 'accepted'}`, () => {
    expectCode(c.error, () => assertIssuableTerms(c.order, BigInt(vectors.now)));
  });
}

for (const c of vectors.clock) {
  test(`clock: ${c.name}`, () => {
    const clock = { now: BigInt(c.now), chainId: c.chainId, factory: c.factory, executed: c.executed };
    expectCode(c.execute, () => assertExecutable(vectors.clockOrder, clock));
    expectCode(c.refund, () =>
      assert.equal(assertRefundable(vectors.clockOrder, clock), vectors.clockOrder.refundTo),
    );
  });
}

test('an order that could not be issued still hashes, and is refundable after expiry', () => {
  const order = { ...vectors.clockOrder, expiry: '18446744073709551615', maxFee: '0' };
  rejectsWith('ExpiryTooFar', () => assertIssuableTerms(order, BigInt(vectors.now)));
  assert.match(orderCommitment(order), /^0x/);
  const clock = { chainId: order.chainId, factory: order.factory, executed: false };
  assert.equal(assertRefundable(order, { ...clock, now: 1n << 64n }), order.refundTo);
});

const buy = vectors.issue[0].order;
const context = (patch: Partial<IssuanceContext> = {}): IssuanceContext => ({
  now: BigInt(vectors.now),
  chainId: buy.chainId,
  factory: buy.factory,
  settlementToken: buy.tokenIn,
  approvedAssets: [buy.tokenOut],
  policy: { root: buy.policyRoot, version: buy.policyVersion },
  ...patch,
});

test('issuance also checks chain, factory, tokens and the current policy', () => {
  const sell = vectors.issue.find((c: { name: string }) => c.name.startsWith('sell refunds to')).order;
  assert.equal(assertIssuable(buy, context()).nonce, buy.nonce);
  assert.equal(assertIssuable(sell, context()).nonce, sell.nonce);
  const other = `0x${'ee'.repeat(20)}` as const;
  for (const [code, order, patch] of [
    ['WrongChain', buy, { chainId: '56' }],
    ['WrongFactory', buy, { factory: other }],
    ['UnsupportedSettlementToken', buy, { settlementToken: other }],
    ['UnsupportedAsset', buy, { approvedAssets: [other] }],
    ['UnsupportedAsset', sell, { approvedAssets: [] }],
    ['UnauthorizedPolicy', buy, { policy: { root: '999', version: buy.policyVersion } }],
    ['UnauthorizedPolicy', buy, { policy: { root: buy.policyRoot, version: '999' } }],
  ] as const) {
    rejectsWith(code, () => assertIssuable(order, context(patch)));
  }
});
