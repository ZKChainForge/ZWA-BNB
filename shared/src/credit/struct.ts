/**
 * One definition per hashed struct: its type string, field order, parsing and
 * digest all come from the same list, so they cannot disagree.
 * digest = keccak256(abi.encode(TYPEHASH, ...fields)), the EIP-712 hashStruct.
 */
import {
  abiEncodeStatic,
  keccak,
  keccakUtf8,
  parseAddress,
  parseBytes32,
  parseNonzeroBytes32,
  parsePositiveUint,
  parseUint,
  requireExactKeys,
  UINT256_MAX,
  UINT64_MAX,
} from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { fail } from '../errors.ts';
import { MAX_AMOUNT } from '../order.ts';

type Word = bigint | Hex | boolean;
export interface Field {
  type: string;
  parse: (value: unknown) => Word;
}

const field = (type: string, parse: (value: unknown) => Word): Field => ({ type, parse });

/** Field kinds. Each takes the error code to raise, which Solidity shares. */
export const f = {
  chainId: (code: string) => field('uint256', (v) => parsePositiveUint(v, UINT256_MAX, code)),
  address: (code: string) => field('address', (v) => parseAddress(v, code)),
  id: (code: string) => field('bytes32', (v) => parseNonzeroBytes32(v, code)),
  /** bytes32 that may be zero, where zero has a defined meaning. */
  word: (code: string) => field('bytes32', (v) => parseBytes32(v, code)),
  amount: (code: string) => field('uint256', (v) => parsePositiveUint(v, MAX_AMOUNT, code)),
  u8: (code: string, max = 255n) => field('uint8', (v) => parseUint(v, max, code)),
  u16: (code: string, max: bigint) => field('uint16', (v) => parseUint(v, max, code)),
  u32: (code: string) => field('uint32', (v) => parseUint(v, (1n << 32n) - 1n, code)),
  u64: (code: string) => field('uint64', (v) => parseUint(v, UINT64_MAX, code)),
  positiveU64: (code: string) => field('uint64', (v) => parsePositiveUint(v, UINT64_MAX, code)),
  bool: (code: string) =>
    field('bool', (v) => (typeof v === 'boolean' ? v : fail(code, 'must be boolean'))),
};

export interface Struct<T> {
  readonly typeString: string;
  readonly typeHash: Hex;
  readonly fields: readonly (keyof T & string)[];
  /** Validate untrusted input. Returns a new object with keys in canonical order. */
  parse(input: unknown): T;
  digest(input: unknown): Hex;
}

/**
 * `check` sees decoded integers, so its comparisons cannot be done on strings
 * by mistake. It runs after every field has passed on its own.
 */
export function defineStruct<T>(
  name: string,
  malformed: string,
  fields: Record<keyof T & string, Field>,
  check: (value: Record<keyof T & string, bigint>, parsed: T) => void = () => {},
): Struct<T> {
  const keys = Object.keys(fields) as (keyof T & string)[];
  const typeString = `${name}(${keys.map((key) => `${fields[key].type} ${key}`).join(',')})`;
  const typeHash = keccakUtf8(typeString);

  function decode(input: unknown): { parsed: T; words: (bigint | Hex)[] } {
    const raw = requireExactKeys(input, keys, malformed);
    const parsed: Record<string, unknown> = {};
    const values: Record<string, bigint> = {};
    const words: (bigint | Hex)[] = [];
    for (const key of keys) {
      const value = fields[key].parse(raw[key]);
      parsed[key] = typeof value === 'bigint' ? value.toString() : value;
      const encoded = typeof value === 'boolean' ? (value ? 1n : 0n) : value;
      values[key] = BigInt(encoded);
      words.push(encoded);
    }
    check(values as Record<keyof T & string, bigint>, parsed as T);
    return { parsed: parsed as T, words };
  }

  return {
    typeString,
    typeHash,
    fields: keys,
    parse: (input) => decode(input).parsed,
    digest: (input) => keccak(abiEncodeStatic([typeHash, ...decode(input).words])),
  };
}
