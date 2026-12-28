/** Recoverable secp256k1 signatures over 32-byte digests: 65 bytes, r || s || v. */
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { fromHex, keccak, toHex } from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';

/**
 * Recover the signer of a signature whose v is 27 or 28. High-s signatures are
 * rejected, matching common Solidity ECDSA libraries.
 */
export function recoverSigner(digest: Hex, signature: unknown): Hex {
  if (typeof signature !== 'string' || !/^0x[0-9a-f]{130}$/.test(signature)) {
    return fail('InvalidSignature');
  }
  const bytes = fromHex(signature as Hex);
  const v = bytes[64];
  if (v !== 27 && v !== 28) return fail('InvalidSignature');
  try {
    const parsed = secp256k1.Signature.fromBytes(bytes.slice(0, 64), 'compact').addRecoveryBit(
      v - 27,
    );
    if (parsed.hasHighS()) return fail('InvalidSignature');
    const publicKey = parsed.recoverPublicKey(fromHex(digest)).toBytes(false);
    return `0x${keccak(publicKey.slice(1)).slice(-40)}`;
  } catch {
    return fail('InvalidSignature');
  }
}

/** For a client-held key, such as the per-order access key. Never call this on a server. */
export function signDigest(digest: Hex, key: Uint8Array): Hex {
  const bytes = secp256k1.sign(fromHex(digest), key, { prehash: false, format: 'recovered' });
  return toHex(Uint8Array.from([...bytes.slice(1), 27 + (bytes[0] as number)]));
}

export function keyAddress(key: Uint8Array): Hex {
  return `0x${keccak(secp256k1.getPublicKey(key, false).slice(1)).slice(-40)}`;
}
