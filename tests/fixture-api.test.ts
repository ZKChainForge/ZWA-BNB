import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ENDPOINTS,
  FIXTURE_NOTICE,
  orderResponseSchema,
  ORDER_STATES,
  packProofInputs,
} from '@zwa/shared';
import { createFixtureApi } from '../service/src/fixture-api.ts';
import { loadVectors } from './helpers.ts';

const order = loadVectors('order-v1.json').valid[0].order;
const credit = loadVectors('credit-v1.json');
const ZCASH_REFUND = 'u1fixtureonlynotarealaddress';
const bytes32 = `0x${'ab'.repeat(32)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const call = async (
  api: ReturnType<typeof createFixtureApi>,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: Loose }> => {
  const response = await api.handle(
    new Request(`http://fixture.local${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
  );
  return { status: response.status, body: await response.json() };
};
const createBody = { schema: 'zwa.order.v1', order, zcashRefundAddress: ZCASH_REFUND };
const proof = `0x${'00'.repeat(256)}`;

const requests: Record<keyof typeof ENDPOINTS, [string, unknown?]> = {
  listMarkets: ['/markets'],
  createOrder: ['/orders', createBody],
  submitProof: [
    '/orders/fixture-awaiting-eligibility/proof',
    undefined, // filled in below, it depends on the sample order
  ],
  getOrder: ['/orders/fixture-completed'],
  issueCredential: [
    '/credentials',
    { investorClass: 1, jurisdiction: 356, subjectCommitment: '5', recipientSetRoot: '7' },
  ],
  listCredentialLeaves: ['/credentials/leaves'],
  quoteLoan: [
    '/loans/quote',
    {
      marketId: bytes32,
      borrower: order.recipient,
      collateralAmount: '2000000000000000000',
      principal: '250000000000000000000',
      termSeconds: 2_592_000,
    },
  ],
  borrow: [
    '/loans',
    {
      offerId: bytes32,
      loanTermsHash: bytes32,
      eligibility: { result: credit.result, attestation: '0x01' },
      requireWaiver: false,
    },
  ],
  repay: ['/loans/fixture-loan/repay', { mode: 'FULL' }],
  releaseCollateral: ['/loans/fixture-loan/release', { amount: '1' }],
  lenderSupply: ['/lender/supply', { marketId: bytes32, lender: order.recipient, amount: '1' }],
  lenderWithdraw: ['/lender/withdraw', { marketId: bytes32, lender: order.recipient, amount: '1' }],
  creditConsent: [
    '/credit/consent',
    {
      decision: 'OPT_IN',
      borrowerCommitment: bytes32,
      offerId: bytes32,
      loanTermsHash: bytes32,
      policyVersion: '1',
    },
  ],
  creditEligibility: ['/credit/eligibility/fixture-pending'],
};

/** Collect every key in a JSON value. */
function walk(value: Loose, visit: (key: string, value: Loose) => void): void {
  if (typeof value !== 'object' || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    visit(key, child);
    walk(child, visit);
  }
}

function assertHarmless(body: Loose): void {
  assert.equal(body.mode, 'FIXTURE');
  assert.equal(body.fixtureNotice, FIXTURE_NOTICE);
  assert.equal(body.canFund, false);
  assert.equal(body.canExecute, false);
  walk(body, (key, value) => {
    if (/transaction|txid|deposit|funding|receipt|execution|predictedOrderAddress|attestation/i.test(key)) {
      assert.equal(value, null, key);
    }
    if (/unsignedCalls|leaves/.test(key)) assert.deepEqual(value, []);
    if (/^(available|waiverAvailable|waiverApplied)$/.test(key)) assert.equal(value, false, key);
    if (key === 'status') assert.notEqual(value, 'PRECHECK_PASSED');
  });
}

for (const [name, endpoint] of Object.entries(ENDPOINTS)) {
  test(`${endpoint.method} ${endpoint.path} returns a labelled, harmless fixture`, async () => {
    const api = createFixtureApi();
    let [path, body] = requests[name as keyof typeof ENDPOINTS];
    if (name === 'submitProof') {
      const sample = await call(api, 'GET', '/orders/fixture-awaiting-eligibility');
      body = { proof, publicInputs: packProofInputs(sample.body.data.order, '456') };
    }
    const response = await call(api, endpoint.method, path, body);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assertHarmless(response.body);
    endpoint.response.parse(response.body);
  });
}

test('there is a sample order for every lifecycle state, none with evidence', async () => {
  const api = createFixtureApi();
  for (const state of ORDER_STATES) {
    const id = `fixture-${state.toLowerCase().replaceAll('_', '-')}`;
    const { status, body } = await call(api, 'GET', `/orders/${id}`);
    assert.equal(status, 200);
    assert.equal(body.data.state, state);
    assert.equal(body.data.timeline.at(-1).state, state);
    assertHarmless(body);
  }
});

test('the fixture schema cannot express a payable address, transaction or receipt', async () => {
  const { body } = await call(createFixtureApi(), 'GET', '/orders/fixture-completed');
  assert.ok(orderResponseSchema.safeParse(body).success);
  const tx = { transactionHash: bytes32, blockNumber: '1', finalized: true };
  for (const patch of [
    { predictedOrderAddress: order.recipient },
    { execution: tx },
    {
      funding: {
        provider: 'NEAR_INTENTS_1CLICK',
        swapType: 'EXACT_OUTPUT',
        depositAddress: 't1x',
        zecAmountZatoshis: '1',
        quoteExpiresAt: 1,
      },
    },
    { eligibility: { status: 'PRECHECK_PASSED', rejectionCode: null } },
  ]) {
    const forged = { ...body, data: { ...body.data, ...patch } };
    assert.equal(orderResponseSchema.safeParse(forged).success, false);
  }
  assert.equal(orderResponseSchema.safeParse({ ...body, canFund: true }).success, false);
  assert.equal(orderResponseSchema.safeParse({ ...body, canExecute: true }).success, false);
});

test('created orders: idempotent repeat, duplicate nonce 409, no state advance on proof', async () => {
  const api = createFixtureApi();
  const first = await call(api, 'POST', '/orders', createBody);
  const again = await call(api, 'POST', '/orders', createBody);
  assert.equal(again.body.data.orderId, first.body.data.orderId);

  const conflict = await call(api, 'POST', '/orders', {
    ...createBody,
    order: { ...order, minOutput: '1' + order.minOutput },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'DuplicateNonce');
  assertHarmless(conflict.body);

  const id = first.body.data.orderId;
  const submitted = await call(api, 'POST', `/orders/${id}/proof`, {
    proof,
    publicInputs: packProofInputs(order, '456'),
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.data.state, 'AWAITING_ELIGIBILITY');
  assert.equal(submitted.body.data.eligibility.status, 'NOT_VERIFIED_FIXTURE');
});

test('proof inputs for another order are refused', async () => {
  const api = createFixtureApi();
  const { body } = await call(api, 'POST', '/orders', createBody);
  const other = { ...order, recipient: `0x${'c4'.repeat(20)}` };
  const response = await call(api, 'POST', `/orders/${body.data.orderId}/proof`, {
    proof,
    publicInputs: packProofInputs(other, '456'),
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.error.code, 'ProofInputMismatch');
});

test('invalid requests are refused with a labelled error', async () => {
  const api = createFixtureApi();
  const cases: [string, string, unknown, number][] = [
    ['POST', '/orders', '{', 400],
    ['POST', '/orders', {}, 400],
    ['POST', '/orders', { ...createBody, order: { ...order, exactInput: 100 } }, 400],
    ['POST', '/orders', { ...createBody, order: { ...order, expiry: '0' } }, 400],
    ['POST', '/orders', { ...createBody, zcashRefundAddress: order.recipient }, 400],
    ['POST', '/orders', { ...createBody, privateKey: 'x' }, 400],
    ['POST', '/orders', 'x'.repeat(70_000), 413],
    ['POST', '/orders/fixture-completed/proof', { proof: '0x00', publicInputs: [] }, 400],
    ['POST', '/loans/fixture-loan/repay', { mode: 'PARTIAL', amount: '0' }, 400],
    ['GET', '/orders/unknown', undefined, 404],
    ['GET', '/nope', undefined, 404],
    ['DELETE', '/orders/fixture-completed', undefined, 405],
    ['GET', '/orders', undefined, 405],
  ];
  for (const [method, path, body, status] of cases) {
    const response = await call(api, method, path, body);
    assert.equal(response.status, status, `${method} ${path} ${JSON.stringify(response.body)}`);
    assertHarmless(response.body);
    assert.ok(response.body.error.code);
  }
});

test('a loan request with an eligibility claim still gets no waiver', async () => {
  const response = await call(createFixtureApi(), 'POST', '/loans', requests.borrow[1]);
  assert.equal(response.body.data.waiverApplied, false);
});

test('opting out leaves standard borrowing available', async () => {
  const response = await call(createFixtureApi(), 'POST', '/credit/consent', {
    ...(requests.creditConsent[1] as object),
    decision: 'OPT_OUT',
  });
  assert.equal(response.body.data.status, 'OPTED_OUT');
  assert.equal(response.body.data.standardBorrowingAvailable, true);
  assert.equal(response.body.data.waiverAvailable, false);
});

test('250 USDT quote shows the 1.25 USDT standard fee', async () => {
  const response = await call(createFixtureApi(), 'POST', '/loans/quote', requests.quoteLoan[1]);
  assert.equal(response.body.data.standardProtocolFee, '1250000000000000000');
});
