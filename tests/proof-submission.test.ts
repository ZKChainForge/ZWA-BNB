import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assertAdditionsOnly,
  DEFAULT_ROOT_GRACE_SECONDS,
  evaluateProofSubmission,
  isRootAccepted,
  MAX_ROOT_GRACE_SECONDS,
  ORDER_STATES,
  packProofInputs,
  PROOF_REPLACEMENT_STATES,
} from '@zwa/shared';
import type { Hex, OrderState, ProofInputsV1 } from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const order = loadVectors('order-v1.json').valid[0].order;
const EXPIRY = BigInt(order.expiry);
const NOW = EXPIRY - 3_600n;
const OLD_ROOT = '456';
const NEW_ROOT = '789';
const PROOF_A: Hex = `0x${'0a'.repeat(256)}`;
const PROOF_B: Hex = `0x${'0b'.repeat(256)}`;

/** A registry view after a rotation that gave the old root no grace. */
const rotated = (root: string) => (root === NEW_ROOT ? EXPIRY + 1n : 0n);
const before = (root: string) => (root === OLD_ROOT ? EXPIRY + 1n : 0n);

const submit = (
  state: OrderState,
  options: {
    root?: string;
    proof?: Hex;
    submissionId?: Hex | null;
    now?: bigint;
    registry?: (root: string) => bigint;
    publicInputs?: unknown;
  } = {},
) =>
  evaluateProofSubmission(
    { order, state, submissionId: options.submissionId ?? null },
    {
      proof: options.proof ?? PROOF_A,
      publicInputs: options.publicInputs ?? packProofInputs(order, options.root ?? OLD_ROOT),
    },
    { now: options.now ?? NOW, credentialRootAcceptedUntil: options.registry ?? before },
  );

test('a funded order survives a root rotation with a replacement proof', () => {
  const first = submit('AWAITING_ELIGIBILITY');
  assert.equal(first.decision, 'ACCEPT_INITIAL');
  // The root rotates while the customer's ZEC is converting.
  rejectsWith('CredentialRootNotAccepted', () =>
    submit('FUNDED', { registry: rotated, submissionId: first.submissionId }),
  );
  const second = submit('FUNDED', {
    root: NEW_ROOT,
    proof: PROOF_B,
    registry: rotated,
    submissionId: first.submissionId,
  });
  assert.equal(second.decision, 'ACCEPT_REPLACEMENT');
  assert.equal(second.credentialRoot, NEW_ROOT);
  assert.notEqual(second.submissionId, first.submissionId);
});

test('a replacement is possible in the allowed states and in no other', () => {
  for (const state of ORDER_STATES) {
    if (state === 'AWAITING_ELIGIBILITY') continue;
    if (PROOF_REPLACEMENT_STATES.includes(state)) {
      assert.equal(submit(state).decision, 'ACCEPT_REPLACEMENT', state);
    } else {
      rejectsWith('ProofNotAccepted', () => submit(state));
    }
  }
});

test('a replacement cannot change commitment, policy root, recipient or expiry', () => {
  const inputs = packProofInputs(order, NEW_ROOT);
  for (let i = 1; i < 6; i += 1) {
    const changed = [...inputs] as ProofInputsV1;
    changed[i] = (BigInt(inputs[i] as string) + 1n).toString();
    rejectsWith('ProofInputMismatch', () =>
      submit('FUNDED', { publicInputs: changed, registry: rotated }),
    );
  }
  const other = { ...order, recipient: `0x${'c4'.repeat(20)}` };
  rejectsWith('ProofInputMismatch', () =>
    submit('FUNDED', { publicInputs: packProofInputs(other, NEW_ROOT), registry: rotated }),
  );
});

test('no proof is accepted after expiry, even in a state that lags behind the clock', () => {
  assert.equal(submit('FUNDED', { now: EXPIRY }).decision, 'ACCEPT_REPLACEMENT');
  for (const state of ['AWAITING_ELIGIBILITY', 'FUNDED'] as const) {
    rejectsWith('OrderExpired', () => submit(state, { now: EXPIRY + 1n, registry: () => 1n << 63n }));
  }
});

test('repeating a submission is recognised, and another proof for the same root is not', () => {
  const first = submit('FUNDED');
  assert.equal(submit('FUNDED', { submissionId: first.submissionId }).decision, 'DUPLICATE');
  assert.equal(
    submit('FUNDED', { proof: PROOF_B, submissionId: first.submissionId }).decision,
    'ACCEPT_REPLACEMENT',
  );
});

test('root acceptance boundary: inclusive, and zero always means no', () => {
  assert.equal(DEFAULT_ROOT_GRACE_SECONDS, 0n);
  assert.equal(MAX_ROOT_GRACE_SECONDS, 3_600n);
  assert.equal(isRootAccepted(100n, 100n), true);
  assert.equal(isRootAccepted(100n, 101n), false);
  assert.equal(isRootAccepted(0n, 0n), false);
});

test('grace may be requested only when every earlier leaf is unchanged', () => {
  assertAdditionsOnly([], ['5']);
  assertAdditionsOnly(['5', '6'], ['5', '6']);
  assertAdditionsOnly(['5', '6'], ['5', '6', '7']);
  for (const next of [['5'], ['6', '5'], ['5', '9'], ['5', '0', '7'], []]) {
    rejectsWith('NotAdditionsOnly', () => assertAdditionsOnly(['5', '6'], next));
  }
  rejectsWith('InvalidCredentialLeaf', () => assertAdditionsOnly(['5'], ['5', '5']));
  rejectsWith('InvalidCredentialLeaf', () => assertAdditionsOnly(['5'], ['5', '0']));
});
