import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertProofInputsMatchOrder,
  BN254_SCALAR_FIELD,
  joinCommitment,
  packProofInputs,
  parseProofInputs,
  PROOF_INPUT_NAMES,
  splitCommitment,
} from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const vectors = loadVectors('proof-inputs-v1.json');
const orders = loadVectors('order-v1.json');
const inputs = vectors.orders[0].inputs;
const order = orders.valid[0].order;

test('input names and order are frozen', () => {
  assert.deepEqual(vectors.names, [...PROOF_INPUT_NAMES]);
  assert.deepEqual(vectors.names, [
    'credentialRoot',
    'policyRoot',
    'orderCommitmentHi',
    'orderCommitmentLo',
    'recipient',
    'orderExpiry',
  ]);
});

for (const [i, v] of vectors.orders.entries()) {
  test(`packs and reconstructs: ${v.name}`, () => {
    const packed = packProofInputs(orders.valid[i].order, vectors.credentialRoot);
    assert.deepEqual(packed, v.inputs);
    assert.equal(joinCommitment(BigInt(packed[2]), BigInt(packed[3])), v.commitment);
    for (const value of packed) assert.ok(BigInt(value) < BN254_SCALAR_FIELD);
  });
}

test('splitting is lossless where modular reduction would collide', () => {
  const r = BN254_SCALAR_FIELD;
  const small = `0x${(5n).toString(16).padStart(64, '0')}` as const;
  const large = `0x${(r + 5n).toString(16).padStart(64, '0')}` as const;
  assert.equal(BigInt(small) % r, BigInt(large) % r);
  assert.notDeepEqual(splitCommitment(small), splitCommitment(large));
  const all = `0x${'ff'.repeat(32)}` as const;
  const { hi, lo } = splitCommitment(all);
  assert.equal(joinCommitment(hi, lo), all);
});

test('rejects out-of-range or non-canonical inputs', () => {
  const at = (i: number, value: unknown) =>
    inputs.map((v: string, j: number) => (i === j ? value : v));
  const r = BN254_SCALAR_FIELD.toString();
  const cases: [number, unknown, string][] = [
    [0, '0', 'InvalidCredentialRoot'],
    [0, r, 'InvalidCredentialRoot'],
    [1, '0', 'InvalidPolicyRoot'],
    [1, r, 'InvalidPolicyRoot'],
    [2, (1n << 128n).toString(), 'InvalidCommitmentLimb'],
    [3, (1n << 128n).toString(), 'InvalidCommitmentLimb'],
    [4, '0', 'InvalidRecipient'],
    [4, (1n << 160n).toString(), 'InvalidRecipient'],
    [5, '0', 'InvalidExpiry'],
    [5, (1n << 64n).toString(), 'InvalidExpiry'],
    [5, 1800000000, 'InvalidExpiry'],
  ];
  for (const [i, value, code] of cases) rejectsWith(code, () => parseProofInputs(at(i, value)));
  rejectsWith('MalformedProofInputs', () => parseProofInputs(inputs.slice(0, 5)));
  rejectsWith('MalformedProofInputs', () => parseProofInputs([...inputs, '1']));
});

test('inputs for one order do not match any mutated order', () => {
  assertProofInputsMatchOrder(inputs, order);
  for (const { field, order: mutated } of orders.mutations) {
    assert.throws(() => assertProofInputsMatchOrder(inputs, mutated), field);
  }
});

test('substituting the recipient or policy root is caught', () => {
  const swap = (i: number, value: string) =>
    inputs.map((v: string, j: number) => (i === j ? value : v));
  for (const i of [1, 2, 3, 4, 5]) {
    rejectsWith('ProofInputMismatch', () => assertProofInputsMatchOrder(swap(i, '7'), order));
  }
});
