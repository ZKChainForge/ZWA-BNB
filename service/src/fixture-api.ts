/**
 * Local fixture API. Implements the shared HTTP contract with synthetic data so
 * that frontend work can start before contracts, proofs or routes exist.
 *
 * It has no network client, wallet, signer, database or environment input. Each
 * response is validated against the fixture branch of its schema before it is
 * sent, and that branch cannot express a deposit address, a transaction hash,
 * a receipt, a verified proof or a fee waiver.
 *
 * `handle` uses the Web Request and Response types, the same ones used by
 * Next.js Route Handlers.
 */
import {
  ENDPOINTS,
  FIXTURE_NOTICE,
  keccakUtf8,
  LOAN_FEE_BPS,
  loanTermsHash,
  NonceRegistry,
  protocolFee,
  assertProofInputsMatchOrder,
  ZwaError,
} from '@zwa/shared';
import type { EndpointName, FixtureOrderView, LoanTermsV1 } from '@zwa/shared';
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

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    throw new HttpError(413, 'BODY_TOO_LARGE', 'Request body is too large.');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
  }
}

export function createFixtureApi(): { handle: (request: Request) => Promise<Response> } {
  const nonces = new NonceRegistry();
  const orders = new Map<string, FixtureOrderView>(
    sampleOrders().map((view) => [view.orderId, view]),
  );
  const sampleCount = orders.size;

  function getOrder(id: string | undefined): FixtureOrderView {
    const view = orders.get(id ?? '');
    if (view === undefined) throw new HttpError(404, 'ORDER_NOT_FOUND', 'No such fixture order.');
    return view;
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
  const eligibility = (requestId: string, status: string) => ({
    requestId,
    status,
    eligible: null,
    waiverAvailable: false,
    standardBorrowingAvailable: true,
  });

  // Input shapes are checked by the shared request schema before these run.
  const handlers: Record<
    EndpointName,
    (params: Record<string, string>, body: never) => unknown
  > = {
    listMarkets: () => ({ markets: FIXTURE_MARKETS }),
    createOrder: (_params, body: { order: FixtureOrderView['order'] }) => {
      if (orders.size - sampleCount >= MAX_CREATED_ORDERS) {
        throw new HttpError(429, 'FIXTURE_FULL', 'Restart the fixture API to clear its orders.');
      }
      const status = nonces.claim(body.order);
      const created = fixtureOrderView('pending', body.order, [], false);
      const orderId = `fixture-${created.orderCommitment.slice(2, 26)}`;
      if (status === 'NEW') orders.set(orderId, { ...created, orderId });
      return getOrder(orderId);
    },
    submitProof: ({ id }, body: { publicInputs: unknown }) => {
      const view = getOrder(id);
      if (view.state !== 'AWAITING_ELIGIBILITY') {
        throw new HttpError(409, 'ILLEGAL_STATE', 'This order is not awaiting eligibility.');
      }
      // Structure only. The state does not advance, because nothing was verified.
      assertProofInputsMatchOrder(body.publicInputs, view.order);
      const updated: FixtureOrderView = {
        ...view,
        eligibility: { status: 'NOT_VERIFIED_FIXTURE', rejectionCode: null },
      };
      orders.set(view.orderId, updated);
      return updated;
    },
    getOrder: ({ id }) => getOrder(id),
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
      body: Pick<LoanTermsV1, 'marketId' | 'borrower' | 'collateralAmount' | 'principal'> & {
        termSeconds: number;
      },
    ) => {
      const terms: LoanTermsV1 = {
        chainId: '97',
        lender: FIXTURE_LENDER,
        offerId: keccakUtf8('zwa-fixture-offer'),
        marketId: body.marketId,
        borrower: body.borrower,
        collateralToken: FIXTURE_ASSET_TOKEN,
        collateralAmount: body.collateralAmount,
        loanToken: FIXTURE_SETTLEMENT_TOKEN,
        principal: body.principal,
        protocolFeeBps: LOAN_FEE_BPS.toString(),
        dueAt: String(FIXTURE_TIME + body.termSeconds),
        offerExpiry: String(FIXTURE_TIME + 3_600),
      };
      return {
        terms,
        loanTermsHash: loanTermsHash(terms),
        standardProtocolFee: protocolFee(BigInt(terms.principal), LOAN_FEE_BPS).toString(),
        marketRisk: { borrowRateBps: 500, loanToValueBps: 5_000, liquidationThresholdBps: 7_000 },
      };
    },
    borrow: () => loan('fixture-loan', 'QUOTED'),
    repay: ({ id }) => loan(id ?? '', 'OPEN'),
    releaseCollateral: ({ id }) => loan(id ?? '', 'OPEN'),
    lenderSupply: (_params, body: { marketId: string }) => ({
      marketId: body.marketId,
      supplied: '0',
      withdrawableNow: '0',
      unsignedCalls: [],
    }),
    lenderWithdraw: (_params, body: { marketId: string }) => ({
      marketId: body.marketId,
      supplied: '0',
      withdrawableNow: '0',
      unsignedCalls: [],
    }),
    creditConsent: (_params, body: { decision: 'OPT_IN' | 'OPT_OUT' }) =>
      body.decision === 'OPT_OUT'
        ? eligibility('fixture-opted-out', 'OPTED_OUT')
        : eligibility('fixture-pending', 'PENDING'),
    creditEligibility: ({ id }) =>
      eligibility(id ?? '', id === 'fixture-pending' ? 'PENDING' : 'UNAVAILABLE'),
  };

  async function route(request: Request): Promise<Response> {
    const { name, params } = matchRoute(request.method, new URL(request.url).pathname);
    const endpoint = ENDPOINTS[name];
    let body: unknown;
    if ('request' in endpoint) {
      const parsed = endpoint.request.safeParse(await readJson(request));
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
    const response = { ...FLAGS, data: handlers[name](params, body as never) };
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
          return json(error.status, {
            ...FLAGS,
            error: { code: error.code, message: error.message },
          });
        }
        if (error instanceof ZwaError) {
          const status = error.code === 'DuplicateNonce' ? 409 : 422;
          return json(status, { ...FLAGS, error: { code: error.code, message: error.message } });
        }
        return json(500, {
          ...FLAGS,
          error: { code: 'FIXTURE_ERROR', message: 'The fixture API failed.' },
        });
      }
    },
  };
}
