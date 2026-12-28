import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buyFee,
  feeToken,
  LOAN_FEE_BPS,
  MAX_AMOUNT,
  parseOrder,
  protocolFee,
  sellFee,
  TRADE_FEE_BPS,
} from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const vectors = loadVectors('fees-v1.json');
const orders = loadVectors('order-v1.json');
const buy = parseOrder(orders.valid[0].order);
const sell = parseOrder(orders.valid[1].order);
const E18 = 10n ** 18n;

for (const c of vectors.cases) {
  test(`fee: ${c.name}`, () => {
    assert.equal(protocolFee(BigInt(c.amount), BigInt(c.bps)), BigInt(c.fee));
  });
}

test('fee rates match the vector file', () => {
  assert.equal(TRADE_FEE_BPS, BigInt(vectors.tradeFeeBps));
  assert.equal(LOAN_FEE_BPS, BigInt(vectors.loanFeeBps));
});

test('rejects out-of-range amounts and rates', () => {
  rejectsWith('InvalidAmount', () => protocolFee(MAX_AMOUNT + 1n, 50n));
  rejectsWith('InvalidAmount', () => protocolFee(-1n, 50n));
  rejectsWith('InvalidFeeBps', () => protocolFee(1n, 10_001n));
  rejectsWith('InvalidFeeBps', () => protocolFee(1n, -1n));
});

test('the fee is always taken in the settlement currency', () => {
  assert.equal(feeToken(buy), buy.tokenIn);
  assert.equal(feeToken(sell), sell.tokenOut);
  assert.equal(feeToken(buy), feeToken(sell));
});

test('buy fee respects the committed ceiling', () => {
  assert.equal(buyFee(buy), E18 / 5n);
  rejectsWith('FeeExceedsMax', () => buyFee({ ...buy, maxFee: (E18 / 5n - 1n).toString() }));
  rejectsWith('InvalidDirection', () => buyFee(sell));
});

test('sell fee must leave the recipient at least minOutput', () => {
  assert.equal(sellFee(sell, 100n * E18), E18 / 5n);
  rejectsWith('InsufficientOutput', () => sellFee(sell, 99n * E18));
  rejectsWith('FeeExceedsMax', () => sellFee(sell, 101n * E18));
  rejectsWith('InvalidDirection', () => sellFee(buy, 100n * E18));
});
