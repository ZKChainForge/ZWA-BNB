import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  create2Address,
  EMPTY_CODE_HASH,
  fromHex,
  keccak,
  predictOrderAddress,
} from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const vectors = loadVectors('create2-v1.json');
const orders = loadVectors('order-v1.json');
const buy = orders.valid[0].order;
const hash = vectors.probeInitCodeHash;

vectors.eip1014.forEach(
  (
    v: { deployer: `0x${string}`; salt: `0x${string}`; initCodeHash: `0x${string}`; expected: string },
    i: number,
  ) => {
    test(`EIP-1014 published example ${i}`, () => {
      assert.equal(create2Address(v.deployer, v.salt, v.initCodeHash), v.expected);
    });
  },
);

test('probe init-code hash is the hash of the probe init code', () => {
  assert.equal(keccak(fromHex(vectors.probeInitCode)), hash);
});

for (const [i, v] of vectors.orders.entries()) {
  test(`predicts the order address: ${v.name}`, () => {
    assert.equal(v.commitment, orders.valid[i].commitment);
    assert.equal(predictOrderAddress(orders.valid[i].order, hash), v.predicted);
  });
}

test('reproduces the address published by the M00 starter candidate', () => {
  const starter = orders.valid.at(-1).order;
  assert.equal(
    predictOrderAddress(starter, `0x${'ab'.repeat(32)}`),
    '0x5d633142890a0450562474b88519f274cbf088b3',
  );
});

test('mutating any order field moves the address', () => {
  const original = predictOrderAddress(buy, hash);
  const seen = new Set([original]);
  for (const { order } of orders.mutations) seen.add(predictOrderAddress(order, hash));
  assert.equal(seen.size, orders.mutations.length + 1);
});

test('changing the init code moves the address', () => {
  assert.notEqual(
    predictOrderAddress(buy, hash),
    predictOrderAddress(buy, keccak(fromHex(`${vectors.probeInitCode}00` as `0x${string}`))),
  );
});

test('refuses missing or empty init code', () => {
  for (const bad of [undefined, '', '0x', `0x${'00'.repeat(32)}`, EMPTY_CODE_HASH]) {
    rejectsWith('InvalidInitCodeHash', () => predictOrderAddress(buy, bad));
  }
});
