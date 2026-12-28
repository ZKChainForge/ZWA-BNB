import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buyFee,
  feeToken,
  LOAN_FEE_BPS,
  loanDisbursement,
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

const applied = loadVectors('fee-application-v1.json');
for (const c of applied.sell) {
  test(`sell: ${c.name}`, () => {
    if (c.error !== '') {
      rejectsWith(c.error, () => sellFee(sell, BigInt(c.gross)));
      return;
    }
    const fee = sellFee(sell, BigInt(c.gross));
    assert.equal(fee, BigInt(c.fee));
    assert.equal(BigInt(c.gross) - fee, BigInt(c.net));
  });
}

test('sell fee applies to a SELL only and stays within its ceiling at any price', () => {
  rejectsWith('InvalidDirection', () => sellFee(buy, 100n * E18));
  let net = 0n;
  for (let gross = 100n * E18; gross < 400n * E18; gross += 7n * 10n ** 17n + 13n) {
    const fee = sellFee(sell, gross);
    assert.ok(fee <= BigInt(sell.maxFee));
    assert.ok(gross - fee > net, 'a better price must pay the seller more');
    net = gross - fee;
  }
});

for (const c of applied.loan) {
  test(`loan: ${c.name}`, () => {
    assert.deepEqual(loanDisbursement(BigInt(c.principal), c.waived), {
      principalOwed: BigInt(c.principal),
      protocolFee: BigInt(c.fee),
      netDisbursement: BigInt(c.net),
    });
  });
}

test('only a literal true waives the loan fee, and a zero loan is refused', () => {
  for (const value of ['true', 1, undefined, null, {}]) {
    assert.equal(loanDisbursement(250n * E18, value as never).protocolFee, 1_250_000_000_000_000_000n);
  }
  rejectsWith('InvalidAmount', () => loanDisbursement(0n, false));
  rejectsWith('InvalidAmount', () => loanDisbursement(MAX_AMOUNT + 1n, true));
});
