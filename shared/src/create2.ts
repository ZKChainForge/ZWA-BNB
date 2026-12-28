/**
 * Order address prediction.
 *
 *   address = last20(keccak256(0xff ++ factory ++ orderCommitment ++ initCodeHash))
 *
 * The init-code hash must be keccak256 of the exact creation bytecode the
 * factory passes to CREATE2, including any constructor arguments. It is
 * published by the factory milestone (V03) and must never be a placeholder on a
 * path that can receive funds.
 */
import { concat, fromHex, keccak, parseNonzeroBytes32 } from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { orderCommitment, parseOrder } from './order.ts';

/** keccak256 of zero bytes: what an empty or missing artifact hashes to. */
export const EMPTY_CODE_HASH: Hex =
  '0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470';

/** Raw EIP-1014 formula. Prefer `predictOrderAddress`. */
export function create2Address(deployer: Hex, salt: Hex, initCodeHash: Hex): Hex {
  if (!/^0x[0-9a-f]{40}$/.test(deployer)) fail('InvalidFactory');
  if (!/^0x[0-9a-f]{64}$/.test(salt)) fail('InvalidSalt');
  if (!/^0x[0-9a-f]{64}$/.test(initCodeHash)) fail('InvalidInitCodeHash');
  const digest = keccak(
    concat(Uint8Array.of(0xff), fromHex(deployer), fromHex(salt), fromHex(initCodeHash)),
  );
  return `0x${digest.slice(-40)}`;
}

export function predictOrderAddress(orderInput: unknown, initCodeHashInput: unknown): Hex {
  const order = parseOrder(orderInput);
  const initCodeHash = parseNonzeroBytes32(initCodeHashInput, 'InvalidInitCodeHash');
  if (initCodeHash === EMPTY_CODE_HASH) fail('InvalidInitCodeHash', 'hash of empty init code');
  return create2Address(order.factory, orderCommitment(order), initCodeHash);
}
