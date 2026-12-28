/**
 * Accepting a first or a replacement eligibility proof.
 *
 * An order keeps its commitment, recipient, policy root and expiry for life, so
 * a replacement may change only the credential root and the proof bytes. That is
 * what a buyer needs after a root rotation, and nothing more.
 *
 * ACCEPT means "run the verifier now". It never means the proof is valid: the
 * current proof stays in place until the verifier has accepted the new one.
 */
import { concat, fromHex, keccak } from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { isOrderExpired, orderCommitment, parseOrder } from './order.ts';
import type { OrderState } from './order-state.ts';
import { assertProofInputsMatchOrder } from './proof-inputs.ts';
import { isRootAccepted } from './root-registry.ts';

/** States in which an order may still execute and so may need a fresh proof. */
export const PROOF_REPLACEMENT_STATES: readonly OrderState[] = [
  'AWAITING_PAYMENT',
  'PAYMENT_DETECTED',
  'CONVERSION_PENDING',
  'FUNDED',
];

export type ProofDecision = 'ACCEPT_INITIAL' | 'ACCEPT_REPLACEMENT' | 'DUPLICATE';

/** Identifies a submission for idempotency only. Proofs are malleable: never a nullifier. */
export function proofSubmissionId(order: unknown, credentialRoot: string, proof: Hex): Hex {
  const root = BigInt(credentialRoot).toString(16).padStart(64, '0');
  return keccak(concat(fromHex(orderCommitment(order)), fromHex(`0x${root}`), fromHex(proof)));
}

export function evaluateProofSubmission(
  current: { order: unknown; state: OrderState; submissionId: Hex | null },
  submission: { proof: Hex; publicInputs: unknown },
  context: { now: bigint; credentialRootAcceptedUntil: (root: string) => bigint },
): { decision: ProofDecision; credentialRoot: string; submissionId: Hex } {
  const order = parseOrder(current.order);
  const inputs = assertProofInputsMatchOrder(submission.publicInputs, order);
  const credentialRoot = inputs[0];
  const submissionId = proofSubmissionId(order, credentialRoot, submission.proof);

  const initial = current.state === 'AWAITING_ELIGIBILITY';
  if (!initial && !PROOF_REPLACEMENT_STATES.includes(current.state)) {
    fail('ProofNotAccepted', `state ${current.state}`);
  }
  // An expired order can only be refunded, whoever proves what.
  if (isOrderExpired(order, context.now)) fail('OrderExpired');
  if (!isRootAccepted(context.credentialRootAcceptedUntil(credentialRoot), context.now)) {
    fail('CredentialRootNotAccepted');
  }
  if (submissionId === current.submissionId) {
    return { decision: 'DUPLICATE', credentialRoot, submissionId };
  }
  return { decision: initial ? 'ACCEPT_INITIAL' : 'ACCEPT_REPLACEMENT', credentialRoot, submissionId };
}
