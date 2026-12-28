/**
 * ZWAOrderV1: the canonical order.
 *
 * commitment = keccak256(abi.encode(ORDER_V1_TYPEHASH, ...fields in declared order))
 *
 * This equals the EIP-712 `hashStruct` of the order, so a signed-order flow can
 * be layered on later without changing any commitment or address. chainId and
 * factory are ordinary bound fields, which is what separates chains and
 * factories even though no EIP-712 domain is applied here.
 */
import {
  abiEncodeStatic,
  keccak,
  keccakUtf8,
  parseAddress,
  parseFieldRoot,
  parseNonzeroBytes32,
  parsePositiveUint,
  parseUint,
  requireExactKeys,
  UINT128_MAX,
  UINT256_MAX,
  UINT64_MAX,
} from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';

export const ORDER_V1_SCHEMA = 'zwa.order.v1';

export const ORDER_V1_TYPE =
  'ZWAOrderV1(uint256 chainId,address factory,uint8 direction,address tokenIn,address tokenOut,uint256 exactInput,uint256 minOutput,uint256 maxFee,address recipient,address refundTo,uint64 expiry,bytes32 nonce,uint256 policyRoot,uint64 policyVersion)';

export const ORDER_V1_TYPEHASH = keccakUtf8(ORDER_V1_TYPE);

export const ORDER_V1_FIELDS = [
  'chainId',
  'factory',
  'direction',
  'tokenIn',
  'tokenOut',
  'exactInput',
  'minOutput',
  'maxFee',
  'recipient',
  'refundTo',
  'expiry',
  'nonce',
  'policyRoot',
  'policyVersion',
] as const;

/** BUY: settlement currency in, asset out. SELL: asset in, settlement currency out. */
export const DIRECTION = { BUY: '0', SELL: '1' } as const;
export type Direction = (typeof DIRECTION)[keyof typeof DIRECTION];

/**
 * Amounts are ABI-encoded as uint256 but bounded to 128 bits, so that
 * `amount * bps` cannot overflow in Solidity.
 */
export const MAX_AMOUNT = UINT128_MAX;

export interface OrderV1 {
  /** Destination chain ID (56 = BNB Smart Chain, 97 = its testnet). */
  chainId: string;
  /** Order factory on the destination chain. */
  factory: Hex;
  direction: Direction;
  tokenIn: Hex;
  tokenOut: Hex;
  /** Exact input in atomic units of tokenIn, inclusive of any BUY-side fee. */
  exactInput: string;
  /** Minimum amount of tokenOut the recipient receives, net of any fee. */
  minOutput: string;
  /** Protocol fee ceiling in the settlement currency: tokenIn on BUY, tokenOut on SELL. */
  maxFee: string;
  recipient: Hex;
  /** BNB Chain refund address for tokenIn. This is NOT the 1Click ZEC refund address. */
  refundTo: Hex;
  /** Unix seconds. Executable while now <= expiry, refundable once now > expiry. */
  expiry: string;
  nonce: Hex;
  /** Canonical nonzero BN254 scalar. */
  policyRoot: string;
  policyVersion: string;
}

interface DecodedOrder {
  order: OrderV1;
  words: (bigint | Hex)[];
}

function decode(input: unknown): DecodedOrder {
  const o = requireExactKeys(input, ORDER_V1_FIELDS, 'MalformedOrder');

  const chainId = parsePositiveUint(o['chainId'], UINT256_MAX, 'InvalidChainId');
  const factory = parseAddress(o['factory'], 'InvalidFactory');
  const direction = parseUint(o['direction'], 1n, 'InvalidDirection');
  const tokenIn = parseAddress(o['tokenIn'], 'InvalidToken');
  const tokenOut = parseAddress(o['tokenOut'], 'InvalidToken');
  if (tokenIn === tokenOut) fail('IdenticalTokens');

  const exactInput = parsePositiveUint(o['exactInput'], MAX_AMOUNT, 'InvalidExactInput');
  const minOutput = parsePositiveUint(o['minOutput'], MAX_AMOUNT, 'InvalidMinOutput');
  const maxFee = parseUint(o['maxFee'], MAX_AMOUNT, 'InvalidMaxFee');
  // The fee must stay strictly below the settlement-currency leg it is taken from.
  const settlementLeg = direction === 0n ? exactInput : minOutput;
  if (maxFee >= settlementLeg) fail('InvalidMaxFee', 'not below the settlement-currency amount');

  const recipient = parseAddress(o['recipient'], 'InvalidRecipient');
  const refundTo = parseAddress(o['refundTo'], 'InvalidRefundAddress');
  // Tokens sent to the factory or to a token contract would be stranded.
  const sinks = [factory, tokenIn, tokenOut];
  if (sinks.includes(recipient)) fail('InvalidRecipient', 'factory or token contract');
  if (sinks.includes(refundTo)) fail('InvalidRefundAddress', 'factory or token contract');

  const expiry = parsePositiveUint(o['expiry'], UINT64_MAX, 'InvalidExpiry');
  const nonce = parseNonzeroBytes32(o['nonce'], 'InvalidNonce');
  const policyRoot = parseFieldRoot(o['policyRoot'], 'InvalidPolicyRoot');
  const policyVersion = parsePositiveUint(o['policyVersion'], UINT64_MAX, 'InvalidPolicyVersion');

  return {
    order: {
      chainId: chainId.toString(),
      factory,
      direction: direction === 0n ? DIRECTION.BUY : DIRECTION.SELL,
      tokenIn,
      tokenOut,
      exactInput: exactInput.toString(),
      minOutput: minOutput.toString(),
      maxFee: maxFee.toString(),
      recipient,
      refundTo,
      expiry: expiry.toString(),
      nonce,
      policyRoot: policyRoot.toString(),
      policyVersion: policyVersion.toString(),
    },
    words: [
      chainId,
      factory,
      direction,
      tokenIn,
      tokenOut,
      exactInput,
      minOutput,
      maxFee,
      recipient,
      refundTo,
      expiry,
      nonce,
      policyRoot,
      policyVersion,
    ],
  };
}

/** Validate untrusted input and return a new order with keys in canonical order. */
export function parseOrder(input: unknown): OrderV1 {
  return decode(input).order;
}

/** The 480-byte hash preimage: type hash followed by fourteen static words. */
export function encodeOrder(input: unknown): Uint8Array {
  return abiEncodeStatic([ORDER_V1_TYPEHASH, ...decode(input).words]);
}

export function orderCommitment(input: unknown): Hex {
  return keccak(encodeOrder(input));
}

/** Byte-stable JSON, for storage and comparison. Never hash this; hash the ABI encoding. */
export function canonicalOrderJson(input: unknown): string {
  return JSON.stringify(parseOrder(input));
}

/** Reject an order presented to a different chain or factory than it commits to. */
export function assertOrderDomain(
  order: OrderV1,
  domain: { chainId: string; factory: Hex },
): void {
  if (order.chainId !== domain.chainId) fail('WrongChain');
  if (order.factory !== domain.factory) fail('WrongFactory');
}

/** The expiry second itself is still executable; refunds open one second later. */
export function isOrderExpired(order: OrderV1, nowSeconds: bigint): boolean {
  return nowSeconds > BigInt(order.expiry);
}

/**
 * Reference rule for nonce reuse within one (chain, factory). Resubmitting the
 * identical order is idempotent. The same nonce with any different term is an
 * error. In-memory: the production service needs a unique database index on
 * (chain_id, factory, nonce) instead.
 */
export class NonceRegistry {
  readonly #claims = new Map<string, Hex>();

  claim(order: OrderV1): 'NEW' | 'EXISTING' {
    const key = `${order.chainId}:${order.factory}:${order.nonce}`;
    const commitment = orderCommitment(order);
    const existing = this.#claims.get(key);
    if (existing === undefined) {
      this.#claims.set(key, commitment);
      return 'NEW';
    }
    if (existing !== commitment) fail('DuplicateNonce');
    return 'EXISTING';
  }
}
