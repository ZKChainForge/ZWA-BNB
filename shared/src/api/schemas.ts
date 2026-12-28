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
import type { Principal } from '../authorization.ts';
import { parseEligibilityResult } from '../credit/eligibility.ts';
import { loanTermsHash, parseLoanTerms } from '../credit/loan.ts';
import { ZCASH_ADDRESS_PATTERN } from '../funding-request.ts';
import { ORDER_STATES } from '../order-state.ts';
import type { OrderState } from '../order-state.ts';
import { DIRECTION, ORDER_V1_SCHEMA, orderCommitment, parseOrder } from '../order.ts';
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
/** canFund is false everywhere except in an order that carries a payment instruction. */
const liveFlags = {
  mode: z.literal('LIVE'),
  canFund: z.literal(false),
  canExecute: z.boolean(),
};

export const errorResponseSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...fixtureFlags, error: errorSchema }),
  z.strictObject({ ...liveFlags, error: errorSchema }),
]);

/**
 * Success envelope. The fixture branch may use a narrower data schema. Only the
 * order response can set canFund, and it ties the flag to its data.
 */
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
  /** PAUSED stops new trades and loans. It never stops a refund or a repayment. */
  status: z.enum(['OPEN', 'PAUSED', 'UNVERIFIED']),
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
export const liveMarketSchema = marketSchema
  .refine((m) => m.available === (m.status === 'OPEN'), 'available must mean OPEN')
  .refine((m) => (m.disabledReason === null) === m.available, 'say why a market is unavailable')
  .refine((m) => !m.available || m.token !== null, 'an open market needs a verified token')
  .refine((m) => m.available || !m.borrowEligible, 'a closed market cannot accept new loans');
export const marketsResponseSchema = envelope(
  z.strictObject({ markets: z.array(liveMarketSchema) }),
  z.strictObject({
    markets: z.array(
      marketSchema.extend({
        status: z.literal('UNVERIFIED'),
        available: z.literal(false),
        borrowEligible: z.literal(false),
        token: z.null(),
      }),
    ),
  }),
);

// ----------------------------------------------------------------- orders

/**
 * How the order is paid. The Zcash address is where 1Click returns ZEC if the
 * conversion fails. It is distinct from order.refundTo, which receives tokenIn
 * on BNB Chain, and it exists only for a ZEC-funded BUY.
 */
export const fundingRouteSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('ZEC_1CLICK'),
    zcashRefundAddress: z.string().max(512).regex(ZCASH_ADDRESS_PATTERN, 'expected a Zcash address'),
  }),
  z.strictObject({ kind: z.literal('DIRECT_TOKEN') }),
]);

export const createOrderRequestSchema = z
  .strictObject({
    schema: z.literal(ORDER_V1_SCHEMA),
    order: orderSchema,
    /** Access key address. The request must be signed by it. */
    owner: addressSchema,
    funding: fundingRouteSchema,
  })
  .refine(
    (v) => (v.order.direction === DIRECTION.BUY) === (v.funding.kind === 'ZEC_1CLICK'),
    'a BUY is funded through ZEC_1CLICK and a SELL through DIRECT_TOKEN',
  );

export const orderEligibilitySchema = z.strictObject({
  status: z.enum([
    'NOT_SUBMITTED',
    'PRECHECK_PASSED',
    /** A root rotation or revocation retired the root of the current proof. */
    'REPLACEMENT_REQUIRED',
    'REJECTED',
    'NOT_VERIFIED_FIXTURE',
  ]),
  rejectionCode: z.string().nullable(),
  /** 0 before any proof, then +1 for the first proof and for each replacement. */
  proofRevision: z.number().int().nonnegative(),
});

export const fundingInstructionSchema = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('NEAR_INTENTS_1CLICK'),
    /** EXACT_OUTPUT so the order address receives exactly order.exactInput. */
    swapType: z.literal('EXACT_OUTPUT'),
    depositAddress: z.string().min(1),
    zecAmountZatoshis: positiveAmount,
    quoteExpiresAt: unixSecondsSchema,
  }),
  /** SELL: a plain transfer of tokenIn to the order address. */
  z.strictObject({
    provider: z.literal('DIRECT_TOKEN_TRANSFER'),
    token: addressSchema,
    depositAddress: addressSchema,
    amount: positiveAmount,
  }),
]);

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
  /**
   * Digest of the stored funding request. The client recomputes it to confirm
   * the ZEC refund address and owner without the server echoing either.
   */
  fundingRequestDigest: bytes32Schema.nullable(),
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

type LiveOrderView = z.infer<typeof orderViewSchema>;
const PROVEN: readonly OrderState[] = [
  'AWAITING_PAYMENT',
  'PAYMENT_DETECTED',
  'CONVERSION_PENDING',
  'FUNDED',
  'EXECUTION_PENDING',
  'COMPLETED',
];
/** No money is known to have arrived, so an address shown here invites a payment. */
const UNFUNDED: readonly OrderState[] = ['AWAITING_ELIGIBILITY', 'AWAITING_PAYMENT'];

/**
 * Every way a LIVE order can contradict itself. Empty means consistent. It cannot
 * tell whether the funding gate ran: a service builds its responses with
 * `liveOrderResponse`, which can.
 */
export function orderContradictions(v: LiveOrderView): string[] {
  const found: string[] = [];
  const must = (holds: boolean, message: string) => {
    if (!holds) found.push(message);
  };
  const { state, order, eligibility, funding, execution, refund, receipt } = v;
  const buy = order.direction === DIRECTION.BUY;

  must(v.orderCommitment === orderCommitment(order), 'orderCommitment is not the hash of order');
  must(v.fundingRequestDigest !== null, 'a live order needs a funding request');
  must(v.timeline.at(-1)?.state === state, 'the timeline must end in the current state');
  must(
    v.timeline.every((entry, i) => i === 0 || entry.at >= (v.timeline[i - 1]?.at ?? 0)),
    'the timeline must not go backwards',
  );

  must(eligibility.status !== 'NOT_VERIFIED_FIXTURE', 'fixture eligibility in a live response');
  must(
    (eligibility.rejectionCode !== null) === (eligibility.status === 'REJECTED'),
    'a rejection code belongs to REJECTED only',
  );
  must(
    (eligibility.proofRevision === 0) === (eligibility.status === 'NOT_SUBMITTED'),
    'proofRevision disagrees with the eligibility status',
  );
  if (PROVEN.includes(state)) {
    must(
      eligibility.status === 'PRECHECK_PASSED' ||
        (eligibility.status === 'REPLACEMENT_REQUIRED' &&
          state !== 'EXECUTION_PENDING' &&
          state !== 'COMPLETED'),
      `${state} requires an accepted proof`,
    );
  }
  if (state === 'AWAITING_ELIGIBILITY') {
    must(
      eligibility.status === 'NOT_SUBMITTED' || eligibility.status === 'REJECTED',
      'an accepted proof must advance the order',
    );
  }

  // Ask for new money only once, and only while the order could execute with it.
  // `funding` may be null here too: the gate can refuse for a reason not shown.
  must(
    funding === null || (state === 'AWAITING_PAYMENT' && eligibility.status === 'PRECHECK_PASSED'),
    'funding is shown only while it is payable',
  );
  // The order address can be paid directly, so on its own it is an instruction.
  // Once money has moved it is a record that the customer needs for a refund.
  must(
    v.predictedOrderAddress === null || funding !== null || !UNFUNDED.includes(state),
    'an unfunded order shows its address only with a payment instruction',
  );
  if (funding !== null) {
    must(v.predictedOrderAddress !== null, 'funding requires the order address');
    if (funding.provider === 'DIRECT_TOKEN_TRANSFER') {
      must(!buy, 'a BUY is not funded by a direct transfer');
      must(funding.token === order.tokenIn, 'funding token must be tokenIn');
      must(funding.amount === order.exactInput, 'funding amount must be exactInput');
      must(funding.depositAddress === v.predictedOrderAddress, 'pay the order address');
    } else {
      must(buy, 'a SELL is not funded through 1Click');
    }
  }

  must(
    (execution !== null) === (state === 'EXECUTION_PENDING' || state === 'COMPLETED'),
    'execution belongs to EXECUTION_PENDING and COMPLETED',
  );
  must((receipt !== null) === (state === 'COMPLETED'), 'a receipt belongs to COMPLETED, always');
  if (state === 'COMPLETED' && execution !== null && receipt !== null) {
    must(execution.finalized, 'COMPLETED requires a finalized execution');
    must(receipt.transactionHash === execution.transactionHash, 'receipt of another transaction');
    must(receipt.finalizedBlock === execution.blockNumber, 'receipt of another block');
    must(receipt.recipient === order.recipient, 'receipt for another recipient');
    must(receipt.tokenOut === order.tokenOut, 'receipt for another token');
    must(BigInt(receipt.receivedAmount) >= BigInt(order.minOutput), 'received below minOutput');
    must(BigInt(receipt.protocolFee) <= BigInt(order.maxFee), 'fee above maxFee');
  }
  if (state === 'EXECUTION_PENDING' && execution !== null) {
    must(!execution.finalized, 'a finalized execution must advance the order');
  }

  // A refund record may also exist after COMPLETED, for surplus or late funds.
  if (state === 'REFUNDED') {
    must(refund?.finalized === true, 'REFUNDED requires a finalized refund');
  } else if (state === 'REFUND_PENDING') {
    must(refund?.finalized !== true, 'a finalized refund must advance the order');
  } else {
    must(refund === null || state === 'COMPLETED' || state === 'FAILED', `no refund in ${state}`);
  }
  if (refund !== null) {
    must(!refund.finalized || refund.transactionReference !== null, 'a final refund has a reference');
    must(buy || refund.leg === 'ORDER_BNB', 'a SELL has no ZEC refund');
  }
  return found;
}

export const orderResponseSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...fixtureFlags, data: fixtureOrderViewSchema }),
  z.strictObject({ ...liveFlags, canFund: z.boolean(), data: orderViewSchema }).superRefine((body, ctx) => {
    const found = orderContradictions(body.data);
    const proven = body.data.eligibility.status === 'PRECHECK_PASSED';
    if (body.canFund !== (body.data.funding !== null)) {
      found.push('canFund must say whether a payment instruction is present');
    }
    if (body.canExecute && !(body.data.state === 'FUNDED' && proven)) {
      found.push('canExecute requires FUNDED and an accepted proof');
    }
    for (const message of found) ctx.addIssue({ code: 'custom', message, path: ['data'] });
  }),
]);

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

/**
 * No LIVE response can report a waiver while Group B is provisional. The open
 * requirements are listed in shared/interface-groups.json and in the Group B
 * document. Only Mahesh may change this, once all of them are met.
 */
export const LIVE_WAIVERS_ENABLED: boolean = false;
const WAIVERS_OFF = 'fee waivers are disabled while the credit interfaces are provisional';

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
  /** Fixed in the terms before the loan opens. NONE is a flexible loan. */
  deadline: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('NONE') }),
    z.strictObject({
      kind: z.literal('ZWA_POLICY'),
      termSeconds: z.number().int().positive().max(10 * 365 * 86_400),
    }),
  ]),
});
/** principalOwed is the debt. ZWA's fee comes out of what the borrower receives. */
export const disbursementSchema = z
  .strictObject({
    principalOwed: positiveAmount,
    protocolFee: amountSchema,
    netDisbursement: amountSchema,
  })
  .refine(
    (d) => BigInt(d.principalOwed) === BigInt(d.protocolFee) + BigInt(d.netDisbursement),
    'principalOwed must equal protocolFee + netDisbursement',
  );
export const loanQuoteSchema = z.strictObject({
  terms: loanTermsSchema,
  loanTermsHash: bytes32Schema,
  standard: disbursementSchema,
  withWaiver: disbursementSchema,
  /** Set by the upstream market. A fee waiver never changes any of these. */
  marketRisk: z.strictObject({
    borrowRateBps: z.number().int().nonnegative(),
    loanToValueBps: bpsSchema,
    liquidationThresholdBps: bpsSchema,
  }),
});
const consistentQuote = loanQuoteSchema.refine(
  (q) =>
    q.loanTermsHash === loanTermsHash(q.terms) &&
    q.standard.principalOwed === q.terms.principal &&
    q.withWaiver.principalOwed === q.terms.principal &&
    q.withWaiver.protocolFee === '0',
  'the quote disagrees with its terms',
);
export const loanQuoteResponseSchema = envelope(consistentQuote, consistentQuote);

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
  loanViewSchema.refine((v) => !v.waiverApplied || LIVE_WAIVERS_ENABLED, WAIVERS_OFF),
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

/** Consent covers one borrower commitment and one policy version. Withdrawal stops new checks. */
export const creditConsentRequestSchema = z.strictObject({
  decision: z.enum(['GRANT', 'WITHDRAW']),
  borrowerCommitment: bytes32Schema,
  policyVersion: chainIdSchema,
});
export const creditConsentSchema = z.strictObject({
  borrowerCommitment: bytes32Schema,
  policyVersion: chainIdSchema,
  status: z.enum(['ACTIVE', 'WITHDRAWN']),
  /** Neither decision changes access to ordinary loans. */
  affectsStandardBorrowing: z.literal(false),
});
export const creditConsentResponseSchema = envelope(creditConsentSchema, creditConsentSchema);

export const creditEligibilityRequestSchema = z.strictObject({
  borrowerCommitment: bytes32Schema,
  offerId: bytes32Schema,
  loanTermsHash: bytes32Schema,
  policyVersion: chainIdSchema,
});
export const creditEligibilitySchema = z.strictObject({
  requestId: reference,
  status: z.enum(['PENDING', 'READY', 'EXPIRED', 'REVOKED', 'UNAVAILABLE']),
  /** The only computed fact ever returned. No score, count or loan history. */
  eligible: z.boolean().nullable(),
  /** True only for a READY, authenticated, positive result. */
  waiverAvailable: z.boolean(),
  /**
   * Whether the market accepts an ordinary loan now. False only for the market
   * reasons listed here. A credit check, or refusing one, can never cause it.
   */
  standardBorrowingAvailable: z.boolean(),
  borrowingDisabledReason: z
    .enum(['MARKET_PAUSED', 'MARKET_CAP_REACHED', 'MARKET_UNVERIFIED'])
    .nullable(),
});
type CreditView = z.infer<typeof creditEligibilitySchema>;
const borrowingExplained = (v: CreditView) =>
  v.standardBorrowingAvailable === (v.borrowingDisabledReason === null);
/** The rules a LIVE credit check will follow, whether or not waivers are enabled. */
export const liveCreditEligibilitySchema = creditEligibilitySchema
  .refine(
    (v) => !v.waiverAvailable || (v.status === 'READY' && v.eligible === true),
    'a waiver requires a READY and eligible result',
  )
  .refine((v) => (v.eligible !== null) === (v.status === 'READY'), 'eligible belongs to READY only')
  .refine(borrowingExplained, 'say why ordinary borrowing is unavailable');
export const creditEligibilityResponseSchema = envelope(
  liveCreditEligibilitySchema.refine((v) => !v.waiverAvailable || LIVE_WAIVERS_ENABLED, WAIVERS_OFF),
  creditEligibilitySchema
    .extend({
      status: z.enum(['PENDING', 'REVOKED', 'UNAVAILABLE']),
      eligible: z.null(),
      waiverAvailable: z.literal(false),
    })
    .refine(borrowingExplained, 'say why ordinary borrowing is unavailable'),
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
    response: creditConsentResponseSchema,
  },
  requestCreditEligibility: {
    method: 'POST',
    path: '/credit/eligibility',
    request: creditEligibilityRequestSchema,
    response: creditEligibilityResponseSchema,
  },
  creditEligibility: {
    method: 'GET',
    path: '/credit/eligibility/:id',
    response: creditEligibilityResponseSchema,
  },
} as const;
export type EndpointName = keyof typeof ENDPOINTS;

/**
 * Who may call each route. The type requires an entry for every endpoint, so a
 * new route cannot ship without a decision. A caller who may not see a resource
 * gets the same 404 as for one that does not exist.
 */
export const ENDPOINT_AUTHORIZATION: Readonly<Record<EndpointName, Principal>> = {
  listMarkets: 'PUBLIC',
  createOrder: 'ORDER_OWNER',
  /** First proof and every replacement. */
  submitProof: 'ORDER_OWNER',
  getOrder: 'ORDER_OWNER',
  issueCredential: 'SIGNED_CALLER',
  /** The complete list, so that nobody learns which credential is in use. */
  listCredentialLeaves: 'PUBLIC',
  quoteLoan: 'PUBLIC',
  borrow: 'BORROWER',
  repay: 'BORROWER',
  releaseCollateral: 'BORROWER',
  lenderSupply: 'LENDER',
  lenderWithdraw: 'LENDER',
  creditConsent: 'BORROWER',
  requestCreditEligibility: 'BORROWER',
  creditEligibility: 'BORROWER',
};

export type Market = z.infer<typeof marketSchema>;
export type OrderView = z.infer<typeof orderViewSchema>;
export type FixtureOrderView = z.infer<typeof fixtureOrderViewSchema>;
export type OrderResponse = z.infer<typeof orderResponseSchema>;
export type LoanView = z.infer<typeof loanViewSchema>;
export type LoanQuote = z.infer<typeof loanQuoteSchema>;
export type CreditEligibility = z.infer<typeof creditEligibilitySchema>;
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
