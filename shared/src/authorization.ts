/**
 * Who may call each API route, and how a caller proves it.
 *
 * There are no accounts. A caller signs each request with a secp256k1 key:
 *  - ORDER_OWNER uses an access key that the client creates for one order. It
 *    holds no funds and never appears on a chain, so it links nothing.
 *  - BORROWER and LENDER use the BNB Chain wallet that holds the position.
 *
 * The digest is EIP-712 so that an ordinary wallet can sign it. It covers the
 * audience, method, path, exact body and a short expiry, and the nonce is single use.
 */
import {
  abiEncodeStatic,
  concat,
  fromHex,
  keccak,
  keccakUtf8,
  parseAddress,
  parseNonzeroBytes32,
  parsePositiveUint,
  UINT64_MAX,
} from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { recoverSigner } from './signature.ts';

export const PRINCIPALS = [
  /** No signature. The response holds no private data. */
  'PUBLIC',
  /** Any valid signature. The route applies its own admission rule. */
  'SIGNED_CALLER',
  /** Signer equals the owner recorded in the order's funding request. */
  'ORDER_OWNER',
  /** Signer is the borrower wallet of the loan, or is enrolled under the borrower commitment. */
  'BORROWER',
  /** Signer equals the lender wallet named in the request. */
  'LENDER',
] as const;
export type Principal = (typeof PRINCIPALS)[number];

export const API_REQUEST_V1_TYPE =
  'ZWAApiRequestV1(address caller,bytes32 audience,bytes32 action,bytes32 bodyHash,uint64 expiresAt,bytes32 nonce)';
export const API_REQUEST_V1_TYPEHASH = keccakUtf8(API_REQUEST_V1_TYPE);
export const API_REQUEST_DOMAIN_SEPARATOR = keccak(
  abiEncodeStatic([
    keccakUtf8('EIP712Domain(string name,string version)'),
    keccakUtf8('ZWA API'),
    keccakUtf8('1'),
  ]),
);
export const MAX_API_REQUEST_LIFETIME_SECONDS = 300n;

export const AUTH_HEADERS = {
  caller: 'x-zwa-caller',
  expiresAt: 'x-zwa-expires-at',
  nonce: 'x-zwa-nonce',
  signature: 'x-zwa-signature',
} as const;

export interface ApiRequestV1 {
  caller: Hex;
  /** Origin of the service, for example https://api.example. Stops reuse on another deployment. */
  audience: string;
  method: string;
  /** Exact path, including identifiers and any query string. */
  path: string;
  /** Exact request body. Empty for a request without one. */
  body: string;
  expiresAt: string;
  nonce: Hex;
}

export function apiRequestDigest(request: ApiRequestV1): Hex {
  const struct = keccak(
    abiEncodeStatic([
      API_REQUEST_V1_TYPEHASH,
      parseAddress(request.caller, 'InvalidCaller'),
      keccakUtf8(request.audience),
      keccakUtf8(`${request.method} ${request.path}`),
      keccakUtf8(request.body),
      parsePositiveUint(request.expiresAt, UINT64_MAX, 'InvalidExpiry'),
      parseNonzeroBytes32(request.nonce, 'InvalidNonce'),
    ]),
  );
  return keccak(concat(Uint8Array.of(0x19, 0x01), fromHex(API_REQUEST_DOMAIN_SEPARATOR), fromHex(struct)));
}

/**
 * Establish who is calling. It proves control of a key and nothing else; the
 * route must still compare the caller with the owner of the resource.
 */
export function authenticateApiRequest(
  request: ApiRequestV1,
  signature: unknown,
  context: { now: bigint; useNonce: (caller: Hex, nonce: Hex) => boolean },
): Hex {
  const digest = apiRequestDigest(request);
  const expiresAt = BigInt(request.expiresAt);
  if (context.now > expiresAt) fail('RequestExpired');
  if (expiresAt > context.now + MAX_API_REQUEST_LIFETIME_SECONDS) fail('RequestExpiryTooFar');
  if (recoverSigner(digest, signature) !== request.caller) fail('WrongCaller');
  // Consume the nonce last, so that an unsigned request cannot burn one.
  if (context.useNonce(request.caller, request.nonce) !== true) fail('RequestReplayed');
  return request.caller;
}
