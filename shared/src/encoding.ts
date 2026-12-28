/**
 * Canonical wire encodings.
 *
 *  - Integers travel as decimal strings: no sign, no leading zero, no exponent.
 *    JavaScript numbers are rejected so that no value can pass through a float.
 *  - Addresses and byte strings travel as lowercase 0x-prefixed hex.
 *  - Hash preimages are Solidity `abi.encode` of static types: one 32-byte
 *    big-endian word per value.
 */
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { fail } from './errors.ts';

export type Hex = `0x${string}`;

export const BN254_SCALAR_FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export const UINT64_MAX = (1n << 64n) - 1n;
export const UINT128_MAX = (1n << 128n) - 1n;
export const UINT160_MAX = (1n << 160n) - 1n;
export const UINT256_MAX = (1n << 256n) - 1n;

const DECIMAL = /^(0|[1-9][0-9]*)$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const BYTES32 = /^0x[0-9a-f]{64}$/;
// 2^256 has 78 decimal digits. Bounding length first keeps BigInt() cheap on hostile input.
const MAX_DECIMAL_DIGITS = 78;

export function parseUint(value: unknown, max: bigint, code: string): bigint {
  if (typeof value !== 'string' || value.length > MAX_DECIMAL_DIGITS || !DECIMAL.test(value)) {
    return fail(code, 'expected a canonical decimal string');
  }
  const n = BigInt(value);
  if (n > max) fail(code, 'integer out of range');
  return n;
}

export function parsePositiveUint(value: unknown, max: bigint, code: string): bigint {
  const n = parseUint(value, max, code);
  if (n === 0n) fail(code, 'must be nonzero');
  return n;
}

/** Canonical, nonzero, lowercase address. Use `normalizeAddress` for user input. */
export function parseAddress(value: unknown, code: string): Hex {
  if (typeof value !== 'string' || !ADDRESS.test(value)) {
    return fail(code, 'expected a lowercase 20-byte hex address');
  }
  if (BigInt(value) === 0n) fail(code, 'zero address');
  return value as Hex;
}

export function parseBytes32(value: unknown, code: string): Hex {
  if (typeof value !== 'string' || !BYTES32.test(value)) {
    return fail(code, 'expected lowercase bytes32 hex');
  }
  return value as Hex;
}

export function parseNonzeroBytes32(value: unknown, code: string): Hex {
  const parsed = parseBytes32(value, code);
  if (BigInt(parsed) === 0n) fail(code, 'must be nonzero');
  return parsed;
}

/** A canonical, nonzero BN254 scalar as a decimal string. Merkle roots use this. */
export function parseFieldRoot(value: unknown, code: string): bigint {
  return parsePositiveUint(value, BN254_SCALAR_FIELD - 1n, code);
}

export function keccak(bytes: Uint8Array): Hex {
  return `0x${bytesToHex(keccak_256(bytes))}`;
}

export function keccakUtf8(text: string): Hex {
  return keccak(utf8ToBytes(text));
}

export function fromHex(hex: Hex): Uint8Array {
  return hexToBytes(hex.slice(2));
}

export function toHex(bytes: Uint8Array): Hex {
  return `0x${bytesToHex(bytes)}`;
}

/** One static ABI word. Addresses and bytes32 are passed as hex, integers as bigint. */
export function word(value: bigint | Hex): Uint8Array {
  const n = typeof value === 'bigint' ? value : BigInt(value);
  if (n < 0n || n > UINT256_MAX) fail('InvalidWord', 'does not fit in 32 bytes');
  return hexToBytes(n.toString(16).padStart(64, '0'));
}

/** Solidity `abi.encode` for static value types only. */
export function abiEncodeStatic(values: readonly (bigint | Hex)[]): Uint8Array {
  return concatBytes(...values.map(word));
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  return concatBytes(...parts);
}

/** EIP-55 checksum of a canonical lowercase address. */
export function checksumAddress(address: Hex): string {
  const body = address.slice(2);
  const hash = keccakUtf8(body).slice(2);
  let out = '0x';
  for (let i = 0; i < body.length; i += 1) {
    const char = body.charAt(i);
    out += Number.parseInt(hash.charAt(i), 16) >= 8 ? char.toUpperCase() : char;
  }
  return out;
}

/**
 * Convert wallet or user input to canonical form. All-lowercase input is
 * accepted as is; mixed case must be a valid EIP-55 checksum, so a mistyped
 * checksummed address is rejected instead of silently lowercased.
 */
export function normalizeAddress(value: unknown, code = 'InvalidAddress'): Hex {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(value)) {
    return fail(code, 'expected a 20-byte hex address');
  }
  const lower = value.toLowerCase() as Hex;
  if (value !== lower && value !== checksumAddress(lower)) fail(code, 'bad EIP-55 checksum');
  return parseAddress(lower, code);
}

/** Reject unknown, missing, inherited or extra keys. */
export function requireExactKeys(
  value: unknown,
  keys: readonly string[],
  code: string,
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail(code, 'expected an object');
  }
  const own = Object.keys(value);
  if (own.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) {
    fail(code, 'unexpected or missing fields');
  }
  return value as Record<string, unknown>;
}
