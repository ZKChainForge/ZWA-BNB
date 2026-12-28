import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertOrderDomain,
  canonicalOrderJson,
  checksumAddress,
  encodeOrder,
  isOrderExpired,
  keccakUtf8,
  NonceRegistry,
  normalizeAddress,
  ORDER_V1_FIELDS,
  ORDER_V1_TYPE,
  ORDER_V1_TYPEHASH,
  orderCommitment,
  parseOrder,
  toHex,
} from '@zwa/shared';
import type { Hex } from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const vectors = loadVectors('order-v1.json');
const base = vectors.valid[0];

test('Keccak-256 matches published empty and "abc" digests', () => {
  assert.equal(
    keccakUtf8(''),
    '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
  );
  assert.equal(
    keccakUtf8('abc'),
    '0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45',
  );
});

test('type string and type hash match the vector file', () => {
  assert.equal(vectors.typeString, ORDER_V1_TYPE);
  assert.equal(vectors.typeHash, ORDER_V1_TYPEHASH);
  assert.deepEqual(vectors.fieldOrder, [...ORDER_V1_FIELDS]);
});

for (const { name, order, encoded, commitment } of vectors.valid) {
  test(`valid order: ${name}`, () => {
    assert.equal(toHex(encodeOrder(order)), encoded);
    assert.equal(encodeOrder(order).length, 480);
    assert.equal(orderCommitment(order), commitment);
  });
}

test('reproduces the hash published by the M00 starter candidate', () => {
  const starter = vectors.valid.find(
    (v: { name: string }) => v.name === 'starter-candidate-compatibility',
  );
  assert.equal(
    orderCommitment(starter.order),
    '0x38b2c7e2d6c941ded2a1719925141b52f2a3fbff204351975e715c5c204dca9c',
  );
});

test('hashing is deterministic and independent of key order', () => {
  const reversed = Object.fromEntries(Object.entries(base.order).reverse());
  assert.equal(orderCommitment(reversed), base.commitment);
  assert.equal(canonicalOrderJson(reversed), canonicalOrderJson(base.order));
  for (let i = 0; i < 100; i += 1) assert.equal(orderCommitment(base.order), base.commitment);
});

test('there is one mutation vector for every field', () => {
  assert.deepEqual(
    vectors.mutations.map((m: { field: string }) => m.field),
    [...ORDER_V1_FIELDS],
  );
});

for (const { field, order, commitment } of vectors.mutations) {
  test(`mutating ${field} changes the commitment`, () => {
    const changed = ORDER_V1_FIELDS.filter((key) => order[key] !== base.order[key]);
    assert.deepEqual(changed, [field]);
    assert.equal(orderCommitment(order), commitment);
    assert.notEqual(commitment, base.commitment);
  });
}

test('all valid and mutated commitments are distinct', () => {
  const all = [...vectors.valid, ...vectors.mutations].map((v) => v.commitment);
  // The chainId mutation is the same order as the "buy-bnb-mainnet-chain-id" case.
  assert.equal(new Set(all).size, all.length - 1);
});

for (const { name, order, expectedError } of vectors.invalid) {
  test(`rejects ${name} with ${expectedError}`, () => {
    rejectsWith(expectedError, () => orderCommitment(order));
  });
}

test('rejects every non-canonical integer spelling', () => {
  const bad = [
    100, 1.5, 100n, null, undefined, '', ' 1', '1 ', '+1', '-1', '01', '0x64', '1e18', '1.0',
    '1_000', '١', 'NaN', '9'.repeat(500),
  ];
  for (const exactInput of bad) {
    rejectsWith('InvalidExactInput', () => parseOrder({ ...base.order, exactInput }));
  }
});

test('rejects malformed addresses and byte strings', () => {
  const lower = base.order.recipient as string;
  const bad = [
    null, 5, '', '0x', lower.slice(2), lower.slice(0, -1), `${lower}0`, lower.toUpperCase(),
    `0x${'C3'.repeat(20)}`, `0x${'g'.repeat(40)}`, ` ${lower}`,
  ];
  for (const recipient of bad) {
    rejectsWith('InvalidRecipient', () => parseOrder({ ...base.order, recipient }));
  }
  rejectsWith('InvalidNonce', () => parseOrder({ ...base.order, nonce: '0x10' }));
});

test('rejects missing, extra, inherited and non-object input', () => {
  const { nonce: _nonce, ...missing } = base.order;
  const inherited = Object.assign(Object.create({ nonce: base.order.nonce }), missing);
  for (const input of [missing, inherited, { ...base.order, memo: 'x' }, [], null, 'order', 1]) {
    rejectsWith('MalformedOrder', () => parseOrder(input));
  }
});

test('address normalization enforces EIP-55 and does not mask typos', () => {
  // Checksummed examples from the EIP-55 specification.
  for (const good of [
    '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359',
    '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB',
    '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb',
  ]) {
    assert.equal(normalizeAddress(good), good.toLowerCase());
    assert.equal(checksumAddress(good.toLowerCase() as Hex), good);
  }
  rejectsWith('InvalidAddress', () =>
    normalizeAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD'),
  );
  rejectsWith('InvalidAddress', () => normalizeAddress(`0x${'0'.repeat(40)}`));
});

test('an order is rejected on any other chain or factory', () => {
  const order = parseOrder(base.order);
  assertOrderDomain(order, { chainId: '97', factory: order.factory });
  rejectsWith('WrongChain', () =>
    assertOrderDomain(order, { chainId: '56', factory: order.factory }),
  );
  rejectsWith('WrongFactory', () =>
    assertOrderDomain(order, { chainId: '97', factory: `0x${'fb'.repeat(20)}` }),
  );
});

test('expiry boundary: usable at expiry, expired one second later', () => {
  const order = parseOrder(base.order);
  assert.equal(isOrderExpired(order, 1_799_999_999n), false);
  assert.equal(isOrderExpired(order, 1_800_000_000n), false);
  assert.equal(isOrderExpired(order, 1_800_000_001n), true);
});

test('duplicate nonce: identical order is idempotent, different terms are rejected', () => {
  const registry = new NonceRegistry();
  const order = parseOrder(base.order);
  assert.equal(registry.claim(order), 'NEW');
  assert.equal(registry.claim(order), 'EXISTING');
  rejectsWith('DuplicateNonce', () =>
    registry.claim(parseOrder({ ...order, minOutput: '1000000000000000000' })),
  );
  assert.equal(registry.claim(parseOrder({ ...order, chainId: '56' })), 'NEW');
  assert.equal(registry.claim(parseOrder({ ...order, factory: `0x${'fb'.repeat(20)}` })), 'NEW');
  assert.equal(registry.claim(parseOrder({ ...order, nonce: `0x${'12'.repeat(32)}` })), 'NEW');
});
