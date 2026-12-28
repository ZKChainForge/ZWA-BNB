/**
 * Local fixture API. Implements the shared HTTP contract with synthetic data so
 * that frontend work can start before contracts, proofs or routes exist.
 *
 * It has no network client, wallet, signer, database or environment input. Each
 * response is validated against the fixture branch of its schema before it is
 * sent, and that branch cannot express a deposit address, a transaction hash,
 * a receipt, a verified proof or a fee waiver.
 *
 * It does enforce the real authorization and resubmission rules, so that a
 * client which works here signs its requests correctly. The built-in samples
 * belong to nobody and any signed caller may read them.
 *
 * `handle` uses the Web Request and Response types, the same ones used by
 * Next.js Route Handlers.
 */
import {
  assertIssuableTerms,
  AUTH_HEADERS,
  authenticateApiRequest,
  ENDPOINT_AUTHORIZATION,
  ENDPOINTS,
  evaluateProofSubmission,
  FIXTURE_NOTICE,
  FundingRequestRegistry,
  fundingRequestDigest,
  keccakUtf8,
  LOAN_FEE_BPS,
  loanDisbursement,
  loanTermsHash,
  NonceRegistry,
  UINT64_MAX,
  ZwaError,
} from '@zwa/shared';
import type {
  EndpointName,
  FixtureOrderView,
  FundingRouteV1,
  Hex,
  LoanDisbursement,
  LoanTermsV2,
} from '@zwa/shared';
import {
  FIXTURE_ASSET_TOKEN,
  FIXTURE_LENDER,
  FIXTURE_MARKETS,
  FIXTURE_SETTLEMENT_TOKEN,
  FIXTURE_TIME,
  fixtureOrderView,
  sampleOrders,
} from './fixture-data.ts';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_CREATED_ORDERS = 1_000;
const MAX_NONCES = 100_000;
/** What a signed request names as its audience. */
export const FIXTURE_AUDIENCE = 'http://127.0.0.1:8787';

const FLAGS = {
  mode: 'FIXTURE',
  fixtureNotice: FIXTURE_NOTICE,
  canFund: false,
  canExecute: false,
} as const;

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Statuses for shared error codes. Anything else is 422. */
const STATUS: Readonly<Record<string, number>> = {
  DuplicateNonce: 409,
  FundingRequestConflict: 409,
  ProofNotAccepted: 409,
  OrderExpired: 409,
  CredentialRootNotAccepted: 409,
  InvalidSignature: 401,
  InvalidCaller: 401,
  WrongCaller: 401,
  RequestExpired: 401,
  RequestExpiryTooFar: 401,
  RequestReplayed: 401,
};

export function fixtureError(status: number, code: string, message: string): Response {
  return json(status, { ...FLAGS, error: { code, message } });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-zwa-mode': 'FIXTURE',
    },
  });
}

function matchRoute(
  method: string,
  pathname: string,
): { name: EndpointName; params: Record<string, string> } {
  const actual = pathname.split('/');
  let pathExists = false;
  for (const [name, endpoint] of Object.entries(ENDPOINTS)) {
    const expected = endpoint.path.split('/');
    if (expected.length !== actual.length) continue;
    const params: Record<string, string> = {};
    const matches = expected.every((part, i) => {
      if (!part.startsWith(':')) return part === actual[i];
      params[part.slice(1)] = actual[i] ?? '';
      return /^[A-Za-z0-9_-]{1,80}$/.test(actual[i] ?? '');
    });
    if (!matches) continue;
    pathExists = true;
    if (endpoint.method === method) return { name: name as EndpointName, params };
  }
  throw pathExists
    ? new HttpError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed for this path.')
    : new HttpError(404, 'NOT_FOUND', 'No such fixture route.');
}

async function readBody(request: Request): Promise<string> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    throw new HttpError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
  }
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  }
}

interface StoredOrder {
  view: FixtureOrderView;
  /** Null for a built-in sample. */
  owner: Hex | null;
  submissionId: Hex | null;
}

export interface FixtureApiOptions {
  /** Unix seconds. Defaults to the real clock. */
  now?: () => number;
}

export function createFixtureApi(options: FixtureApiOptions = {}): {
  handle: (request: Request) => Promise<Response>;
} {
  const now = options.now ?? (() => Math.floor(Date.now() / 1_000));
  const orderNonces = new NonceRegistry();
  const fundingRequests = new FundingRequestRegistry();
  const orders = new Map<string, StoredOrder>(
    sampleOrders().map((view) => [view.orderId, { view, owner: null, submissionId: null }]),
  );
  const sampleCount = orders.size;
  const requestNonces = new Set<string>();
  /**
   * Stand-in for the borrower registry: the first wallet to use a commitment
   * holds it until restart. The real registry requires an enrollment authority.
   */
  const commitmentHolders = new Map<Hex, Hex>();
  const consents = new Map<Hex, 'ACTIVE' | 'WITHDRAWN'>();
  const checks = new Map<string, Hex>();

  function getOrder(id: string | undefined, caller: Hex): StoredOrder {
    const stored = orders.get(id ?? '');
    // Same answer for a missing order and for somebody else's.
    if (stored === undefined || (stored.owner !== null && stored.owner !== caller)) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'No such fixture order.');
    }
    return stored;
  }

  function requireHolder(commitment: Hex, caller: Hex): void {
    const holder = commitmentHolders.get(commitment) ?? caller;
    if (holder !== caller) {
      throw new HttpError(403, 'WRONG_BORROWER', 'This borrower commitment belongs to another wallet.');
    }
    commitmentHolders.set(commitment, caller);
  }

  const loan = (loanId: string, state: 'QUOTED' | 'OPEN') => ({
    loanId,
    state,
    outstandingDebt: '0',
    collateralLocked: '0',
    protocolFeeCharged: '0',
    waiverApplied: false,
    unsignedCalls: [],
  });
  const eligibility = (requestId: string, status: 'PENDING' | 'REVOKED' | 'UNAVAILABLE') => ({
    requestId,
    status,
    eligible: null,
    waiverAvailable: false,
    standardBorrowingAvailable: false,
    borrowingDisabledReason: 'MARKET_UNVERIFIED',
  });
  const strings = (d: LoanDisbursement) => ({
    principalOwed: d.principalOwed.toString(),
    protocolFee: d.protocolFee.toString(),
    netDisbursement: d.netDisbursement.toString(),
  });
  const position = (marketId: string) => ({
    marketId,
    supplied: '0',
    withdrawableNow: '0',
    unsignedCalls: [],
  });
  const requireLender = (lender: Hex, caller: Hex) => {
    if (lender !== caller) {
      throw new HttpError(403, 'WRONG_LENDER', 'The signer is not the lender in the request.');
    }
  };

  // Input shapes are checked by the shared request schema before these run.
  // `caller` is the authenticated signer, or the zero address on a PUBLIC route.
  const handlers: Record<
    EndpointName,
    (params: Record<string, string>, body: never, caller: Hex) => unknown
  > = {
    listMarkets: () => ({ markets: FIXTURE_MARKETS }),
    createOrder: (
      _params,
      body: { order: FixtureOrderView['order']; owner: Hex; funding: FundingRouteV1 },
      caller,
    ) => {
      if (body.owner !== caller) {
        throw new HttpError(403, 'WRONG_OWNER', 'The signer is not the owner in the request.');
      }
      const digest = fundingRequestDigest(body.order, body.owner, body.funding);
      const created = fixtureOrderView('pending', body.order, [], 0);
      const orderId = `fixture-${created.orderCommitment.slice(2, 26)}`;
      if (!orders.has(orderId)) {
        assertIssuableTerms(body.order, BigInt(now()));
        if (orders.size - sampleCount >= MAX_CREATED_ORDERS) {
          throw new HttpError(429, 'FIXTURE_FULL', 'Restart the fixture API to clear its orders.');
        }
      }
      orderNonces.claim(body.order);
      // Rejects the same order with another ZEC refund address, route or owner.
      if (fundingRequests.claim(created.orderCommitment, digest) === 'NEW') {
        orders.set(orderId, {
          view: { ...created, orderId, fundingRequestDigest: digest },
          owner: caller,
          submissionId: null,
        });
      }
      return getOrder(orderId, caller).view;
    },
    submitProof: ({ id }, body: { proof: Hex; publicInputs: unknown }, caller) => {
      const stored = getOrder(id, caller);
      const { view, owner, submissionId } = stored;
      const result = evaluateProofSubmission(
        { order: view.order, state: view.state, submissionId },
        body,
        {
          now: BigInt(owner === null ? FIXTURE_TIME : now()),
          // No registry exists here, so every well-formed root is treated as current.
          credentialRootAcceptedUntil: () => UINT64_MAX,
        },
      );
      if (result.decision === 'DUPLICATE') return view;
      // Structure only. The state does not advance, because nothing was verified.
      const updated: FixtureOrderView = {
        ...view,
        eligibility: {
          status: 'NOT_VERIFIED_FIXTURE',
          rejectionCode: null,
          proofRevision: view.eligibility.proofRevision + 1,
        },
      };
      orders.set(view.orderId, { view: updated, owner, submissionId: result.submissionId });
      return updated;
    },
    getOrder: ({ id }, _body, caller) => getOrder(id, caller).view,
    issueCredential: () => ({
      credentialId: 'fixture-credential',
      status: 'NOT_ISSUED_FIXTURE',
      credentialLeaf: null,
      leafIndex: null,
      expiresAt: null,
    }),
    listCredentialLeaves: () => ({ treeDepth: 20, credentialRoot: null, leaves: [] }),
    quoteLoan: (
      _params,
      body: Pick<LoanTermsV2, 'marketId' | 'borrower' | 'collateralAmount' | 'principal'> & {
        deadline: { kind: 'NONE' } | { kind: 'ZWA_POLICY'; termSeconds: number };
      },
    ) => {
      const offerExpiry = FIXTURE_TIME + 3_600;
      const { deadline } = body;
      const terms: LoanTermsV2 = {
        chainId: '97',
        lender: FIXTURE_LENDER,
        offerId: keccakUtf8('zwa-fixture-offer'),
        marketId: body.marketId,
        borrower: body.borrower,
        borrowerCommitment: `0x${'00'.repeat(32)}`,
        collateralToken: FIXTURE_ASSET_TOKEN,
        collateralAmount: body.collateralAmount,
        loanToken: FIXTURE_SETTLEMENT_TOKEN,
        loanTokenDecimals: '18',
        principal: body.principal,
        protocolFeeBps: LOAN_FEE_BPS.toString(),
        deadlineKind: deadline.kind === 'NONE' ? '0' : '1',
        dueAt: deadline.kind === 'NONE' ? '0' : String(offerExpiry + deadline.termSeconds),
        offerExpiry: String(offerExpiry),
      };
      return {
        terms,
        loanTermsHash: loanTermsHash(terms),
        standard: strings(loanDisbursement(BigInt(terms.principal), false)),
        withWaiver: strings(loanDisbursement(BigInt(terms.principal), true)),
        marketRisk: { borrowRateBps: 500, loanToValueBps: 5_000, liquidationThresholdBps: 7_000 },
      };
    },
    borrow: () => loan('fixture-loan', 'QUOTED'),
    repay: ({ id }) => loan(id ?? '', 'OPEN'),
    releaseCollateral: ({ id }) => loan(id ?? '', 'OPEN'),
    lenderSupply: (_params, body: { marketId: string; lender: Hex }, caller) => {
      requireLender(body.lender, caller);
      return position(body.marketId);
    },
    lenderWithdraw: (_params, body: { marketId: string; lender: Hex }, caller) => {
      requireLender(body.lender, caller);
      return position(body.marketId);
    },
    creditConsent: (
      _params,
      body: { decision: 'GRANT' | 'WITHDRAW'; borrowerCommitment: Hex; policyVersion: string },
      caller,
    ) => {
      requireHolder(body.borrowerCommitment, caller);
      const status = body.decision === 'GRANT' ? 'ACTIVE' : 'WITHDRAWN';
      consents.set(body.borrowerCommitment, status);
      return {
        borrowerCommitment: body.borrowerCommitment,
        policyVersion: body.policyVersion,
        status,
        affectsStandardBorrowing: false,
      };
    },
    requestCreditEligibility: (
      _params,
      body: { borrowerCommitment: Hex; offerId: Hex },
      caller,
    ) => {
      requireHolder(body.borrowerCommitment, caller);
      if (consents.get(body.borrowerCommitment) !== 'ACTIVE') {
        throw new HttpError(409, 'CONSENT_REQUIRED', 'Grant consent before requesting a check.');
      }
      const id = `fixture-check-${keccakUtf8(body.borrowerCommitment + body.offerId).slice(2, 26)}`;
      checks.set(id, body.borrowerCommitment);
      return eligibility(id, 'PENDING');
    },
    creditEligibility: ({ id }, _body, caller) => {
      const commitment = checks.get(id ?? '');
      if (commitment === undefined || commitmentHolders.get(commitment) !== caller) {
        throw new HttpError(404, 'CHECK_NOT_FOUND', 'No such fixture credit check.');
      }
      return eligibility(id ?? '', consents.get(commitment) === 'ACTIVE' ? 'PENDING' : 'REVOKED');
    },
  };

  function authenticate(request: Request, url: URL, body: string): Hex {
    const header = (name: string) => request.headers.get(name) ?? '';
    const caller = header(AUTH_HEADERS.caller) as Hex;
    if (caller === ('' as Hex)) {
      throw new HttpError(401, 'SIGNATURE_REQUIRED', 'This route needs a signed request.');
    }
    return authenticateApiRequest(
      {
        caller,
        audience: FIXTURE_AUDIENCE,
        method: request.method,
        path: url.pathname + url.search,
        body,
        expiresAt: header(AUTH_HEADERS.expiresAt),
        nonce: header(AUTH_HEADERS.nonce) as Hex,
      },
      header(AUTH_HEADERS.signature),
      {
        now: BigInt(now()),
        useNonce: (who, nonce) => {
          const key = `${who}:${nonce}`;
          if (requestNonces.has(key) || requestNonces.size >= MAX_NONCES) return false;
          requestNonces.add(key);
          return true;
        },
      },
    );
  }

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { name, params } = matchRoute(request.method, url.pathname);
    const endpoint = ENDPOINTS[name];
    const text = await readBody(request);
    const caller: Hex =
      ENDPOINT_AUTHORIZATION[name] === 'PUBLIC'
        ? `0x${'00'.repeat(20)}`
        : authenticate(request, url, text);
    let body: unknown;
    if ('request' in endpoint) {
      const parsed = endpoint.request.safeParse(parseJson(text));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new HttpError(
          400,
          'INVALID_REQUEST',
          `${issue?.path.join('.') || 'body'}: ${issue?.message ?? 'invalid'}`,
        );
      }
      body = parsed.data;
    }
    const response = { ...FLAGS, data: handlers[name](params, body as never, caller) };
    // Fail closed: a body that is not a valid FIXTURE body is never sent.
    endpoint.response.parse(response);
    return json(200, response);
  }

  return {
    async handle(request) {
      try {
        return await route(request);
      } catch (error) {
        if (error instanceof HttpError) {
          return fixtureError(error.status, error.code, error.message);
        }
        if (error instanceof ZwaError) {
          return fixtureError(STATUS[error.code] ?? 422, error.code, error.message);
        }
        return fixtureError(500, 'FIXTURE_ERROR', 'The fixture API failed.');
      }
    },
  };
}
