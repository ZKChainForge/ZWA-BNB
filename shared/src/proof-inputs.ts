/**
 * Public inputs of the eligibility proof, version 1.
 *
 * Five logical inputs occupy six BN254 scalars. A Keccak digest is uniform over
 * 2^256 while the scalar field is about 2^253.6, so most digests are not valid
 * scalars. Reducing modulo the field would let several digests share one
 * representation, so the digest is split into two 128-bit limbs instead.
 *
 *   index  signal              range
 *   0      credentialRoot      1 .. r-1
 *   1      policyRoot          1 .. r-1
 *   2      orderCommitmentHi   0 .. 2^128-1   (commitment >> 128)
 *   3      orderCommitmentLo   0 .. 2^128-1   (commitment mod 2^128)
 *   4      recipient           1 .. 2^160-1   (uint160 of the address)
 *   5      orderExpiry         1 .. 2^64-1
 */
import {
  parseBytes32,
  parseFieldRoot,
  parsePositiveUint,
  parseUint,
  UINT128_MAX,
  UINT160_MAX,
  UINT64_MAX,
} from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { orderCommitment, parseOrder } from './order.ts';

export const PROOF_INPUTS_V1_SCHEMA = 'zwa.eligibility-inputs.v1';

export const PROOF_INPUT_NAMES = [
  'credentialRoot',
  'policyRoot',
  'orderCommitmentHi',
  'orderCommitmentLo',
  'recipient',
  'orderExpiry',
] as const;

export type ProofInputsV1 = [string, string, string, string, string, string];

export function splitCommitment(commitment: Hex): { hi: bigint; lo: bigint } {
  const n = BigInt(parseBytes32(commitment, 'InvalidCommitment'));
  return { hi: n >> 128n, lo: n & UINT128_MAX };
}

export function joinCommitment(hi: bigint, lo: bigint): Hex {
  if (hi < 0n || hi > UINT128_MAX || lo < 0n || lo > UINT128_MAX) fail('InvalidCommitmentLimb');
  return `0x${((hi << 128n) | lo).toString(16).padStart(64, '0')}`;
}

export function packProofInputs(orderInput: unknown, credentialRoot: unknown): ProofInputsV1 {
  const order = parseOrder(orderInput);
  const root = parseFieldRoot(credentialRoot, 'InvalidCredentialRoot');
  const { hi, lo } = splitCommitment(orderCommitment(order));
  return [
    root.toString(),
    order.policyRoot,
    hi.toString(),
    lo.toString(),
    BigInt(order.recipient).toString(),
    order.expiry,
  ];
}

/** Range-check public inputs received from a prover. */
export function parseProofInputs(input: unknown): ProofInputsV1 {
  if (!Array.isArray(input) || input.length !== PROOF_INPUT_NAMES.length) {
    return fail('MalformedProofInputs', 'expected six signals');
  }
  return [
    parseFieldRoot(input[0], 'InvalidCredentialRoot').toString(),
    parseFieldRoot(input[1], 'InvalidPolicyRoot').toString(),
    parseUint(input[2], UINT128_MAX, 'InvalidCommitmentLimb').toString(),
    parseUint(input[3], UINT128_MAX, 'InvalidCommitmentLimb').toString(),
    parsePositiveUint(input[4], UINT160_MAX, 'InvalidRecipient').toString(),
    parsePositiveUint(input[5], UINT64_MAX, 'InvalidExpiry').toString(),
  ];
}

/**
 * Structural check only: the inputs describe this order. It says nothing about
 * whether a proof is valid, and must never be reported as verification.
 */
export function assertProofInputsMatchOrder(input: unknown, orderInput: unknown): ProofInputsV1 {
  const actual = parseProofInputs(input);
  const expected = packProofInputs(orderInput, actual[0]);
  PROOF_INPUT_NAMES.forEach((name, i) => {
    if (actual[i] !== expected[i]) fail('ProofInputMismatch', name);
  });
  return actual;
}

/** Named inputs, in the shape a Circom witness calculator expects. */
export function toCircuitInput(inputs: ProofInputsV1): Record<string, string> {
  return Object.fromEntries(PROOF_INPUT_NAMES.map((name, i) => [name, inputs[i] as string]));
}
