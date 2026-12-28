/**
 * HTTP API contract, version 1. Runtime schemas; types are inferred from them.
 *
 * Every body is an envelope. `mode: "FIXTURE"` bodies are synthetic, and their
 * schema makes funding, execution, transaction references and receipts
 * unrepresentable. Token amounts are decimal strings in atomic units.
 */
import { z } from 'zod';
import {
  BN254_SCALAR_FIELD,
  parseUint,
  UINT128_MAX,
  UINT64_MAX,
} from '../encoding.ts';
import type { Hex } from '../encoding.ts';
import { parseEligibilityResult, parseLoanTerms } from '../credit/eligibility.ts';
import { ORDER_STATES } from '../order-state.ts';
import { ORDER_V1_SCHEMA, parseOrder } from '../order.ts';
import { parseProofInputs } from '../proof-inputs.ts';

// ------------------------------------------------------------- primitives

const uintString = (max: bigint) =>
  z.string().refine((value) => {
    try {
      parseUint(value, max, 'x');
      return true;
    } catch {
      return false;
    }
  }, 'expected a canonical decimal integer string in range');

const hex = (bytes: number) =>
  z
    .string()
    .regex(new RegExp(`^0x[0-9a-f]{${bytes * 2}}$`), `expected ${bytes}-byte lowercase hex`)
    .transform((value) => value as Hex);

/** Adapt a throwing canonical parser into a schema. */
const canonical = <T>(parse: (input: unknown) => T) =>
  z.unknown().transform((value, ctx): T => {
    try {
      return parse(value);
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'invalid' });
      return z.NEVER;
    }
  });

export const amountSchema = uintString(UINT128_MAX);
export const chainIdSchema = uintString(UINT64_MAX);
export const fieldElementSchema = uintString(BN254_SCALAR_FIELD - 1n);
export const addressSchema = hex(20);
export const bytes32Schema = hex(32);
export const unixSecondsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const bpsSchema = z.number().int().min(0).max(10_000);
const positiveAmount = amountSchema.refine((value) => value !== '0', 'must be nonzero');
const reference = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);

export const orderSchema = canonical(parseOrder);
export const loanTermsSchema = canonical(parseLoanTerms);
export const eligibilityResultSchema = canonical(parseEligibilityResult);
export const proofInputsSchema = canonical(parseProofInputs);

/** abi.encode(uint256[2] a, uint256[2][2] b, uint256[2] c): 8 words. */
export const groth16ProofSchema = hex(256);

// --------------------------------------------------------------- envelope

export const FIXTURE_NOTICE =
  'SYNTHETIC FIXTURE. Not real market data, not a real order. Funding and execution are disabled.';

export const errorSchema = z.strictObject({
  code: z.string(),
  message: z.string(),
});

const fixtureFlags = {
  mode: z.literal('FIXTURE'),
  fixtureNotice: z.literal(FIXTURE_NOTICE),
  canFund: z.literal(false),
  canExecute: z.literal(false),
};
const liveFlags = {
  mode: z.literal('LIVE'),
  canFund: z.boolean(),
  canExecute: z.boolean(),
};

export const errorResponseSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...fixtureFlags, error: errorSchema }),
  z.strictObject({ ...liveFlags, error: errorSchema }),
]);

/** Success envelope. The fixture branch may use a narrower data schema. */
const envelope = <L extends z.ZodType, F extends z.ZodType>(live: L, fixture: F) =>
  z.discriminatedUnion('mode', [
    z.strictObject({ ...fixtureFlags, data: fixture }),
    z.strictObject({ ...liveFlags, data: live }),
  ]);

// ---------------------------------------------------------------- markets

export const marketSchema = z.strictObject({
  id: reference,
  category: z.enum(['TOKENIZED_STOCK', 'TOKENIZED_GOLD']),
  symbol: z.string(),
  displayName: z.string(),
  chainId: chainIdSchema,
  /** Null until Vikram's V01 verifies the contract. */
  token: addressSchema.nullable(),
  tokenDecimals: z.number().int().min(0).max(30).nullable(),
  settlementSymbol: z.literal('USDT'),
  settlementDecimals: z.number().int().min(0).max(30),
  directions: z.array(z.enum(['BUY', 'SELL'])),
  tradeFeeBps: bpsSchema,
  available: z.boolean(),
  disabledReason: z.string().nullable(),
  borrowEligible: z.boolean(),
  quote: z
    .strictObject({
      direction: z.enum(['BUY', 'SELL']),
      exactInput: amountSchema,
      minOutput: amountSchema,
      quotedAt: unixSecondsSchema,
      expiresAt: unixSecondsSchema,
    })
    .nullable(),
});
export const marketsResponseSchema = envelope(
  z.strictObject({ markets: z.array(marketSchema) }),
  z.strictObject({
    markets: z.array(marketSchema.extend({ available: z.literal(false), token: z.null() })),
  }),
);

// ----------------------------------------------------------------- orders

export const createOrderRequestSchema = z.strictObject({
  schema: z.literal(ORDER_V1_SCHEMA),
  order: orderSchema,
  /**
   * Where 1Click returns ZEC if conversion fails. Distinct from order.refundTo,
   * which receives tokenIn on BNB Chain. Syntax only; the wallet and 1Click
   * decide whether the address is usable.
   */
  zcashRefundAddress: z
    .string()
    .max(512)
    .regex(/^(u1|zs1|t1|t3)[A-Za-z0-9]+$/, 'expected a Zcash address'),
});

export const orderEligibilitySchema = z.strictObject({
  status: z.enum(['NOT_SUBMITTED', 'PRECHECK_PASSED', 'REJECTED', 'NOT_VERIFIED_FIXTURE']),
  rejectionCode: z.string().nullable(),
});

export const fundingInstructionSchema = z.strictObject({
  provider: z.literal('NEAR_INTENTS_1CLICK'),
  /** EXACT_OUTPUT so the order address receives exactly order.exactInput. */
  swapType: z.literal('EXACT_OUTPUT'),
  depositAddress: z.string(),
  zecAmountZatoshis: positiveAmount,
  quoteExpiresAt: unixSecondsSchema,
});

export const executionSchema = z.strictObject({
  transactionHash: bytes32Schema,
  blockNumber: chainIdSchema,
  finalized: z.boolean(),
});

export const refundSchema = z.strictObject({
  /** ORIGIN_ZEC is paid by 1Click; ORDER_BNB is paid by the order contract. */
  leg: z.enum(['ORIGIN_ZEC', 'ORDER_BNB']),
  amount: amountSchema,
  transactionReference: z.string().nullable(),
  finalized: z.boolean(),
});

export const receiptSchema = z.strictObject({
  transactionHash: bytes32Schema,
  recipient: addressSchema,
  tokenOut: addressSchema,
  /** Measured balance change, not a quoted amount. */
  receivedAmount: positiveAmount,
  protocolFee: amountSchema,
  finalizedBlock: chainIdSchema,
});

const orderCore = {
  orderId: reference,
  schema: z.literal(ORDER_V1_SCHEMA),
  order: orderSchema,
  orderCommitment: bytes32Schema,
  state: z.enum(ORDER_STATES),
  eligibility: orderEligibilitySchema,
  timeline: z.array(z.strictObject({ state: z.enum(ORDER_STATES), at: unixSecondsSchema })),
};
export const orderViewSchema = z.strictObject({
  ...orderCore,
  predictedOrderAddress: addressSchema.nullable(),
  funding: fundingInstructionSchema.nullable(),
  execution: executionSchema.nullable(),
  refund: refundSchema.nullable(),
  receipt: receiptSchema.nullable(),
});
/** A fixture order can show any state but can never name a payable address or a transaction. */
export const fixtureOrderViewSchema = z.strictObject({
  ...orderCore,
  eligibility: orderEligibilitySchema.extend({
    status: z.enum(['NOT_SUBMITTED', 'NOT_VERIFIED_FIXTURE']),
  }),
  predictedOrderAddress: z.null(),
  funding: z.null(),
  execution: z.null(),
  refund: z.null(),
  receipt: z.null(),
});
export const orderResponseSchema = envelope(orderViewSchema, fixtureOrderViewSchema);

export const submitProofRequestSchema = z.strictObject({
  proof: groth16ProofSchema,
  publicInputs: proofInputsSchema,
});

// ------------------------------------------------------------ credentials

export const issueCredentialRequestSchema = z.strictObject({
  investorClass: z.number().int().min(1).max(255),
  jurisdiction: z.number().int().min(1).max(65_535),
  /** Commitment to the holder's secret. The secret itself never leaves the browser. */
  subjectCommitment: fieldElementSchema,
  /** Root over the holder's approved recipient addresses. */
  recipientSetRoot: fieldElementSchema,
});
export const credentialSchema = z.strictObject({
  credentialId: reference,
  status: z.enum(['ISSUED', 'REVOKED', 'NOT_ISSUED_FIXTURE']),
  credentialLeaf: fieldElementSchema.nullable(),
  leafIndex: z.number().int().nonnegative().nullable(),
  expiresAt: unixSecondsSchema.nullable(),
});
export const credentialResponseSchema = envelope(
  credentialSchema,
  credentialSchema.extend({
    status: z.literal('NOT_ISSUED_FIXTURE'),
    credentialLeaf: z.null(),
    leafIndex: z.null(),
    expiresAt: z.null(),
  }),
);

/**
 * Always the complete list. Asking for a single Merkle path would tell the
 * server which credential is being used.
 */
export const credentialLeavesSchema = z.strictObject({
  treeDepth: z.number().int().positive(),
  credentialRoot: fieldElementSchema.nullable(),
  leaves: z.array(fieldElementSchema),
});
export const credentialLeavesResponseSchema = envelope(
  credentialLeavesSchema,
  credentialLeavesSchema.extend({
    credentialRoot: z.null(),
    leaves: z.array(fieldElementSchema).length(0),
  }),
);

// ---------------------------------------------------------------- lending

/** The user's own wallet signs these. The service never holds a user key. */
export const unsignedCallSchema = z.strictObject({
  chainId: chainIdSchema,
  to: addressSchema,
  data: z.string().regex(/^0x([0-9a-f]{2})*$/),
  value: amountSchema,
});
const noCalls = z.array(unsignedCallSchema).length(0);

export const loanQuoteRequestSchema = z.strictObject({
  marketId: bytes32Schema,
  borrower: addressSchema,
  collateralAmount: positiveAmount,
  principal: positiveAmount,
  termSeconds: z.number().int().positive(),
});
export const loanQuoteSchema = z.strictObject({
  terms: loanTermsSchema,
  loanTermsHash: bytes32Schema,
  standardProtocolFee: amountSchema,
  /** Set by the upstream market. A fee waiver never changes any of these. */
  marketRisk: z.strictObject({
    borrowRateBps: z.number().int().nonnegative(),
    loanToValueBps: bpsSchema,
    liquidationThresholdBps: bpsSchema,
  }),
});
export const loanQuoteResponseSchema = envelope(loanQuoteSchema, loanQuoteSchema);

export const borrowRequestSchema = z.strictObject({
  offerId: bytes32Schema,
  loanTermsHash: bytes32Schema,
  /** Null means standard terms. */
  eligibility: z
    .strictObject({
      result: eligibilityResultSchema,
      attestation: z.string().regex(/^0x([0-9a-f]{2})+$/),
    })
    .nullable(),
  /** False: a denied waiver charges the standard fee. True: abort instead of charging it. */
  requireWaiver: z.boolean(),
});
export const repayRequestSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('PARTIAL'), amount: positiveAmount }),
  z.strictObject({ mode: z.literal('FULL') }),
]);
export const releaseCollateralRequestSchema = z.strictObject({ amount: positiveAmount });

export const loanViewSchema = z.strictObject({
  loanId: reference,
  state: z.enum(['QUOTED', 'OPEN', 'REPAID', 'DEFAULTED', 'LIQUIDATED']),
  outstandingDebt: amountSchema,
  collateralLocked: amountSchema,
  protocolFeeCharged: amountSchema,
  waiverApplied: z.boolean(),
  unsignedCalls: z.array(unsignedCallSchema),
});
export const loanResponseSchema = envelope(
  loanViewSchema,
  loanViewSchema.extend({ waiverApplied: z.literal(false), unsignedCalls: noCalls }),
);

export const lenderSupplyRequestSchema = z.strictObject({
  marketId: bytes32Schema,
  lender: addressSchema,
  amount: positiveAmount,
});
export const lenderWithdrawRequestSchema = z.strictObject({
  marketId: bytes32Schema,
  lender: addressSchema,
  amount: positiveAmount,
});
export const lenderPositionSchema = z.strictObject({
  marketId: bytes32Schema,
  supplied: amountSchema,
  /** May be below `supplied` when borrowers are using the liquidity. */
  withdrawableNow: amountSchema,
  unsignedCalls: z.array(unsignedCallSchema),
});
export const lenderPositionResponseSchema = envelope(
  lenderPositionSchema,
  lenderPositionSchema.extend({ unsignedCalls: noCalls }),
);

// --------------------------------------------------------- private credit

export const creditConsentRequestSchema = z.strictObject({
  decision: z.enum(['OPT_IN', 'OPT_OUT']),
  borrowerCommitment: bytes32Schema,
  offerId: bytes32Schema,
  loanTermsHash: bytes32Schema,
  policyVersion: chainIdSchema,
});
export const creditEligibilitySchema = z.strictObject({
  requestId: reference,
  status: z.enum([
    'NOT_REQUESTED',
    'OPTED_OUT',
    'PENDING',
    'READY',
    'EXPIRED',
    'REVOKED',
    'UNAVAILABLE',
  ]),
  /** The only computed fact ever returned. No score, count or loan history. */
  eligible: z.boolean().nullable(),
  /** True only for a READY, authenticated, positive result. */
  waiverAvailable: z.boolean(),
  /** Borrowing on standard terms never depends on this check. */
  standardBorrowingAvailable: z.literal(true),
});
export const creditEligibilityResponseSchema = envelope(
  creditEligibilitySchema.refine(
    (v) => !v.waiverAvailable || (v.status === 'READY' && v.eligible === true),
    'a waiver requires a READY and eligible result',
  ),
  creditEligibilitySchema.extend({ eligible: z.null(), waiverAvailable: z.literal(false) }),
);

// -------------------------------------------------------------- endpoints

export const ENDPOINTS = {
  listMarkets: { method: 'GET', path: '/markets', response: marketsResponseSchema },
  createOrder: {
    method: 'POST',
    path: '/orders',
    request: createOrderRequestSchema,
    response: orderResponseSchema,
  },
  submitProof: {
    method: 'POST',
    path: '/orders/:id/proof',
    request: submitProofRequestSchema,
    response: orderResponseSchema,
  },
  getOrder: { method: 'GET', path: '/orders/:id', response: orderResponseSchema },
  issueCredential: {
    method: 'POST',
    path: '/credentials',
    request: issueCredentialRequestSchema,
    response: credentialResponseSchema,
  },
  listCredentialLeaves: {
    method: 'GET',
    path: '/credentials/leaves',
    response: credentialLeavesResponseSchema,
  },
  quoteLoan: {
    method: 'POST',
    path: '/loans/quote',
    request: loanQuoteRequestSchema,
    response: loanQuoteResponseSchema,
  },
  borrow: {
    method: 'POST',
    path: '/loans',
    request: borrowRequestSchema,
    response: loanResponseSchema,
  },
  repay: {
    method: 'POST',
    path: '/loans/:id/repay',
    request: repayRequestSchema,
    response: loanResponseSchema,
  },
  releaseCollateral: {
    method: 'POST',
    path: '/loans/:id/release',
    request: releaseCollateralRequestSchema,
    response: loanResponseSchema,
  },
  lenderSupply: {
    method: 'POST',
    path: '/lender/supply',
    request: lenderSupplyRequestSchema,
    response: lenderPositionResponseSchema,
  },
  lenderWithdraw: {
    method: 'POST',
    path: '/lender/withdraw',
    request: lenderWithdrawRequestSchema,
    response: lenderPositionResponseSchema,
  },
  creditConsent: {
    method: 'POST',
    path: '/credit/consent',
    request: creditConsentRequestSchema,
    response: creditEligibilityResponseSchema,
  },
  creditEligibility: {
    method: 'GET',
    path: '/credit/eligibility/:id',
    response: creditEligibilityResponseSchema,
  },
} as const;
export type EndpointName = keyof typeof ENDPOINTS;

export type Market = z.infer<typeof marketSchema>;
export type OrderView = z.infer<typeof orderViewSchema>;
export type FixtureOrderView = z.infer<typeof fixtureOrderViewSchema>;
export type OrderResponse = z.infer<typeof orderResponseSchema>;
export type LoanView = z.infer<typeof loanViewSchema>;
export type LoanQuote = z.infer<typeof loanQuoteSchema>;
export type CreditEligibility = z.infer<typeof creditEligibilitySchema>;
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
