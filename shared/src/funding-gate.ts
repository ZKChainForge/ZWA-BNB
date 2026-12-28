/**
 * The one gate between an order and a request for money.
 *
 * `authorizeFunding` is the only function that creates a payment instruction. It
 * takes no instruction as input: it builds one from the order, the destination
 * it recomputed and the checked quote. An API response can show an instruction
 * only by handing over the authorization this function returned.
 *
 * THIS IS FOR NEW MONEY ONLY. Never ask it about money that was already sent. A
 * refund follows `assertRefundable` in order-policy.ts, which knows nothing about
 * pauses, roots, proofs, verifiers, markets or quotes. If the gate closes after a
 * customer has paid, the order still executes or refunds by its own rules.
 *
 * It fails closed: a value that is missing, unreadable or stale refuses.
 */
import { predictOrderAddress } from './create2.ts';
import {
  keccakUtf8,
  parseNonzeroBytes32,
  parsePositiveUint,
  UINT64_MAX,
} from './encoding.ts';
import type { Hex } from './encoding.ts';
import { fail } from './errors.ts';
import { fundingRequestDigest, parseFundingRoute, ZCASH_ADDRESS_PATTERN } from './funding-request.ts';
import { assertIssuableTerms, MIN_ORDER_LIFETIME_SECONDS } from './order-policy.ts';
import type { OrderState } from './order-state.ts';
import { assertOrderDomain, orderCommitment, parseOrder } from './order.ts';
import type { Direction, OrderV1 } from './order.ts';
import { isRootAccepted } from './root-registry.ts';

/** BNB Smart Chain and its testnet. */
export const SUPPORTED_CHAIN_IDS: readonly string[] = ['56', '97'];

/** keccak256 of the test probe in shared/vectors/create2-v1.json. Never an order contract. */
export const PROBE_INIT_CODE_HASH: Hex =
  '0xfb9fb2e46931e8f1035a5e589b31d7d69ea44e15806b1c71dfee37cebbbf6b16';

export const VERIFY_ELIGIBILITY_SIGNATURE =
  'verifyEligibility((uint256,address,uint8,address,address,uint256,uint256,uint256,address,address,uint64,bytes32,uint256,uint64),uint256,bytes)';
/** What the verifier adapter returns for an accepted proof, and for nothing else. */
export const VERIFY_ELIGIBILITY_SELECTOR = keccakUtf8(VERIFY_ELIGIBILITY_SIGNATURE).slice(0, 10) as Hex;

/**
 * How the shortest order lifetime is split: time to pay, then time for the
 * conversion, finality and execution. PROVISIONAL until the real route is measured.
 */
export const MIN_QUOTE_REMAINING_SECONDS = 600n;
export const MIN_SETTLEMENT_SECONDS = MIN_ORDER_LIFETIME_SECONDS - MIN_QUOTE_REMAINING_SECONDS;
/** Chain values older than this are read again, not trusted. */
export const MAX_OBSERVATION_AGE_SECONDS = 60n;

/** One approved direction of one approved pair. */
export interface ApprovedMarket {
  direction: Direction;
  tokenIn: Hex;
  tokenOut: Hex;
  status: 'OPEN' | 'PAUSED' | 'UNVERIFIED';
  /** Largest order.exactInput, in atomic units of tokenIn. */
  maxExactInput: bigint;
}

/** The reviewed release. Configuration, never taken from a request. */
export interface FundingRelease {
  chainId: string;
  factory: Hex;
  initCodeHash: Hex;
  verificationKeyHash: Hex;
  markets: readonly ApprovedMarket[];
}

/** What the service stored for the order. */
export interface FundingRecord {
  order: unknown;
  state: OrderState;
  owner: unknown;
  route: unknown;
  /** Written once, together with the order. */
  fundingRequestDigest: unknown;
  /** Status of the current proof, as in the API. */
  eligibility: string;
}

/** Read from the chain in one request, for this order. */
export interface ChainObservation {
  /** Timestamp of the block everything here was read at. */
  observedAt: bigint;
  chainId: string;
  /** factory.initCodeHash() */
  initCodeHash: Hex;
  /** factory.orderAddress(order) */
  orderAddress: Hex;
  /** factory.executedAt(orderCommitment) */
  executedAt: bigint;
  /** True while new trades are stopped, whoever stopped them. */
  paused: boolean;
  isPolicyAuthorized: (root: string, version: string) => boolean;
  credentialRootAcceptedUntil: (root: string) => bigint;
  /** verifier.verificationKeyHash() */
  verificationKeyHash: Hex;
  /**
   * A read-only verifyEligibility call with the order's current proof. Null when
   * it could not be made. `returned` is the bytes4 it returned, null if it reverted.
   */
  verification: { orderCommitment: Hex; credentialRoot: string; returned: Hex | null } | null;
}

/** A 1Click quote, in the provider's own answer. */
export interface UpstreamQuote {
  swapType: string;
  depositAddress: string;
  zecAmountZatoshis: string;
  destinationChainId: string;
  destinationToken: Hex;
  recipient: Hex;
  amountOut: string;
  refundAddress: string;
  /** Unix seconds at which the deposit address stops accepting money. */
  expiresAt: number;
}

export interface FundingGateInput {
  now: bigint;
  release: FundingRelease;
  record: FundingRecord;
  observed: ChainObservation;
  /** Required for a ZEC-funded BUY. Null for a SELL. */
  quote: UpstreamQuote | null;
}

export type FundingInstruction =
  | {
      provider: 'NEAR_INTENTS_1CLICK';
      swapType: 'EXACT_OUTPUT';
      depositAddress: string;
      zecAmountZatoshis: string;
      quoteExpiresAt: number;
    }
  | {
      provider: 'DIRECT_TOKEN_TRANSFER';
      token: Hex;
      depositAddress: Hex;
      amount: string;
    };

export interface FundingAuthorization {
  readonly orderCommitment: Hex;
  /** The order address, recomputed here. */
  readonly destination: Hex;
  readonly authorizedAt: bigint;
  readonly instruction: Readonly<FundingInstruction>;
}

/** Authorizations made by this module and not used yet. A look-alike object is not in it. */
const unused = new WeakSet<FundingAuthorization>();

/**
 * Authorize ONE request for new money, or throw the reason for refusing it. Run
 * it again for every response. The result cannot be stored and shown later.
 */
export function authorizeFunding(input: FundingGateInput): FundingAuthorization {
  const { now, release, record, observed } = input;
  const order = parseOrder(record.order);
  const commitment = orderCommitment(order);

  // Network and factory.
  if (!SUPPORTED_CHAIN_IDS.includes(release.chainId)) fail('UnsupportedNetwork');
  assertOrderDomain(order, release);
  if (observed.chainId !== release.chainId) fail('WrongChain', 'the RPC endpoint serves another chain');
  const age = now > observed.observedAt ? now - observed.observedAt : observed.observedAt - now;
  if (!(age <= MAX_OBSERVATION_AGE_SECONDS)) fail('StaleObservation');

  // Init code and destination.
  if (release.initCodeHash === PROBE_INIT_CODE_HASH) fail('InvalidInitCodeHash', 'test probe');
  // Also rejects a hash that is missing, zero or of empty code.
  const destination = predictOrderAddress(order, release.initCodeHash);
  if (observed.initCodeHash !== release.initCodeHash) fail('InitCodeHashMismatch');
  if (observed.orderAddress !== destination) fail('DestinationMismatch');

  // Market, cap and pause.
  const [market, ambiguous] = release.markets.filter(
    (m) =>
      m.direction === order.direction && m.tokenIn === order.tokenIn && m.tokenOut === order.tokenOut,
  );
  if (market === undefined || ambiguous !== undefined) return fail('UnsupportedMarket');
  if (market.status !== 'OPEN') fail('MarketNotOpen');
  if (!(BigInt(order.exactInput) <= market.maxExactInput)) fail('OrderCapExceeded');
  if (observed.paused !== false) fail('ProtocolPaused');

  // The order can still execute, with enough time left, and was not used.
  if (observed.executedAt !== 0n) fail('AlreadyExecuted');
  if (record.state !== 'AWAITING_PAYMENT') fail('OrderNotAwaitingPayment', record.state);
  assertIssuableTerms(order, now);

  // Eligibility: the current proof, verified now, under roots that are valid now.
  if (observed.isPolicyAuthorized(order.policyRoot, order.policyVersion) !== true) {
    fail('UnauthorizedPolicy');
  }
  if (record.eligibility === 'REPLACEMENT_REQUIRED') fail('ReplacementProofRequired');
  if (record.eligibility !== 'PRECHECK_PASSED') fail('EligibilityNotVerified', 'no accepted proof');
  const verificationKeyHash = parseNonzeroBytes32(release.verificationKeyHash, 'WrongVerifier');
  if (observed.verificationKeyHash !== verificationKeyHash) fail('WrongVerifier');
  const { verification } = observed;
  if (verification === null) return fail('EligibilityUnavailable');
  if (verification.orderCommitment !== commitment) fail('EligibilityNotVerified', 'proof of another order');
  if (verification.returned !== VERIFY_ELIGIBILITY_SELECTOR) fail('EligibilityNotVerified');
  if (!isRootAccepted(observed.credentialRootAcceptedUntil(verification.credentialRoot), now)) {
    fail('CredentialRootNotAccepted');
  }

  // The route, the owner and both refund destinations are the ones first stored.
  const digest = fundingRequestDigest(order, record.owner, record.route);
  if (record.fundingRequestDigest !== digest) fail('FundingRequestConflict');

  const authorization: FundingAuthorization = Object.freeze({
    orderCommitment: commitment,
    destination,
    authorizedAt: now,
    instruction: Object.freeze(instructionFor(order, destination, input)),
  });
  unused.add(authorization);
  return authorization;
}

function instructionFor(order: OrderV1, destination: Hex, input: FundingGateInput): FundingInstruction {
  const { now, quote } = input;
  const route = parseFundingRoute(input.record.route);
  if (route.kind === 'DIRECT_TOKEN') {
    if (quote !== null) fail('QuoteMismatch', 'a direct transfer has no quote');
    return {
      provider: 'DIRECT_TOKEN_TRANSFER',
      token: order.tokenIn,
      depositAddress: destination,
      amount: order.exactInput,
    };
  }
  if (quote === null) return fail('QuoteRequired');
  const must = (holds: boolean, field: string) => {
    if (!holds) fail('QuoteMismatch', field);
  };
  must(quote.swapType === 'EXACT_OUTPUT', 'swapType');
  must(quote.destinationChainId === order.chainId, 'destinationChainId');
  must(quote.destinationToken === order.tokenIn, 'destinationToken');
  must(quote.recipient === destination, 'recipient');
  must(quote.amountOut === order.exactInput, 'amountOut');
  must(quote.refundAddress === route.zcashRefundAddress, 'refundAddress');
  must(ZCASH_ADDRESS_PATTERN.test(quote.depositAddress), 'depositAddress');
  must(Number.isSafeInteger(quote.expiresAt), 'expiresAt');
  const zatoshis = parsePositiveUint(quote.zecAmountZatoshis, UINT64_MAX, 'QuoteMismatch');
  const expiresAt = BigInt(quote.expiresAt);
  if (expiresAt < now + MIN_QUOTE_REMAINING_SECONDS) fail('QuoteExpiresTooSoon');
  // A payment in the last second of the quote must still have time to settle.
  if (expiresAt + MIN_SETTLEMENT_SECONDS > BigInt(order.expiry)) fail('QuoteOutlivesOrder');
  return {
    provider: 'NEAR_INTENTS_1CLICK',
    swapType: 'EXACT_OUTPUT',
    depositAddress: quote.depositAddress,
    zecAmountZatoshis: zatoshis.toString(),
    quoteExpiresAt: quote.expiresAt,
  };
}

/** Use an authorization once, at once, for the order it was made for. */
export function consumeFundingAuthorization(
  authorization: FundingAuthorization,
  commitment: Hex,
  now: bigint,
): FundingAuthorization {
  if (!unused.delete(authorization)) fail('FundingNotAuthorized', 'not from the gate, or already used');
  if (authorization.orderCommitment !== commitment) fail('FundingNotAuthorized', 'another order');
  const age = now - authorization.authorizedAt;
  if (!(age >= 0n && age <= MAX_OBSERVATION_AGE_SECONDS)) fail('FundingNotAuthorized', 'too old');
  return authorization;
}
