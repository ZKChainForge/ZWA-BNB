import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  apiRequestDigest,
  AUTH_HEADERS,
  ENDPOINT_AUTHORIZATION,
  ENDPOINTS,
  FIXTURE_NOTICE,
  keyAddress,
  loanTermsHash,
  orderResponseSchema,
  orderViewSchema,
  ORDER_STATES,
  packProofInputs,
  PROOF_REPLACEMENT_STATES,
  signDigest,
  toHex,
  unsignedCallSchema,
} from '@zwa/shared';
import { createFixtureApi, FIXTURE_AUDIENCE } from '../service/src/fixture-api.ts';
import { loadVectors } from './helpers.ts';

const [{ order }, { order: sellOrder }] = loadVectors('order-v1.json').valid;
const credit = loadVectors('credit-v2.json');
const ZCASH_REFUND = 'u1fixtureonlynotarealaddress';
const bytes32 = `0x${'ab'.repeat(32)}`;
/** Vector orders expire at 1,800,000,000. */
const NOW = 1_799_990_000;
const api = () => createFixtureApi({ now: () => NOW });

// Ephemeral access keys, generated per run and never written anywhere.
const alice = secp256k1.utils.randomSecretKey();
const mallory = secp256k1.utils.randomSecretKey();
const ALICE = keyAddress(alice);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Api = ReturnType<typeof createFixtureApi>;

/** `key: null` sends an unsigned request. */
const call = async (
  target: Api,
  method: string,
  path: string,
  body?: unknown,
  key: Uint8Array | null = alice,
  headerPatch: Record<string, string> = {},
): Promise<{ status: number; body: Loose }> => {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const headers: Record<string, string> = {};
  if (key !== null) {
    const request = {
      caller: keyAddress(key),
      audience: FIXTURE_AUDIENCE,
      method,
      path,
      body: text,
      expiresAt: String(NOW + 60),
      nonce: toHex(crypto.getRandomValues(new Uint8Array(32))),
    };
    headers[AUTH_HEADERS.caller] = request.caller;
    headers[AUTH_HEADERS.expiresAt] = request.expiresAt;
    headers[AUTH_HEADERS.nonce] = request.nonce;
    headers[AUTH_HEADERS.signature] = signDigest(apiRequestDigest(request), key);
  }
  const response = await target.handle(
    new Request(`http://fixture.local${path}`, {
      method,
      headers: { ...headers, ...headerPatch },
      ...(body === undefined ? {} : { body: text }),
    }),
  );
  return { status: response.status, body: await response.json() };
};
const createBody = {
  schema: 'zwa.order.v1',
  order,
  owner: ALICE,
  funding: { kind: 'ZEC_1CLICK', zcashRefundAddress: ZCASH_REFUND },
};
const proof = `0x${'00'.repeat(256)}`;
const consent = { decision: 'GRANT', borrowerCommitment: bytes32, policyVersion: '2' };
const check = { borrowerCommitment: bytes32, offerId: bytes32, loanTermsHash: bytes32, policyVersion: '2' };
const quote = {
  marketId: bytes32,
  borrower: order.recipient,
  collateralAmount: '2000000000000000000',
  principal: '250000000000000000000',
  deadline: { kind: 'ZWA_POLICY', termSeconds: 2_592_000 },
};

const requests: Record<keyof typeof ENDPOINTS, [string, unknown?]> = {
  listMarkets: ['/markets'],
  createOrder: ['/orders', createBody],
  submitProof: ['/orders/fixture-awaiting-eligibility/proof'], // body depends on the sample order
  getOrder: ['/orders/fixture-completed'],
  issueCredential: [
    '/credentials',
    { investorClass: 1, jurisdiction: 356, subjectCommitment: '5', recipientSetRoot: '7' },
  ],
  listCredentialLeaves: ['/credentials/leaves'],
  quoteLoan: ['/loans/quote', quote],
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
  lenderSupply: ['/lender/supply', { marketId: bytes32, lender: ALICE, amount: '1' }],
  lenderWithdraw: ['/lender/withdraw', { marketId: bytes32, lender: ALICE, amount: '1' }],
  creditConsent: ['/credit/consent', consent],
  requestCreditEligibility: ['/credit/eligibility', check],
  creditEligibility: ['/credit/eligibility/'], // id comes from the request before it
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
    if (key === 'fundingRequestDigest') return; // a hash of the caller's own request
    if (/transaction|txid|deposit|funding|receipt|execution|predictedOrderAddress|attestation/i.test(key)) {
      assert.equal(value, null, key);
    }
    if (/unsignedCalls|leaves/.test(key)) assert.deepEqual(value, []);
    if (/^(available|waiverAvailable|waiverApplied|standardBorrowingAvailable)$/.test(key)) {
      assert.equal(value, false, key);
    }
    if (key === 'status') assert.notEqual(value, 'PRECHECK_PASSED');
  });
}

/** Do what a client must do before calling `name`, and return the request. */
async function prepare(target: Api, name: keyof typeof ENDPOINTS): Promise<[string, unknown?]> {
  const [path, body] = requests[name];
  if (name === 'submitProof') {
    const sample = await call(target, 'GET', '/orders/fixture-awaiting-eligibility');
    return [path, { proof, publicInputs: packProofInputs(sample.body.data.order, '456') }];
  }
  if (name === 'requestCreditEligibility' || name === 'creditEligibility') {
    await call(target, 'POST', '/credit/consent', consent);
  }
  if (name === 'creditEligibility') {
    const { body: created } = await call(target, 'POST', '/credit/eligibility', check);
    return [path + created.data.requestId];
  }
  return [path, body];
}

for (const [key, endpoint] of Object.entries(ENDPOINTS)) {
  const name = key as keyof typeof ENDPOINTS;
  test(`${endpoint.method} ${endpoint.path} returns a labelled, harmless fixture`, async () => {
    const target = api();
    const [path, body] = await prepare(target, name);
    const response = await call(target, endpoint.method, path, body);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assertHarmless(response.body);
    endpoint.response.parse(response.body);
  });

  test(`${endpoint.method} ${endpoint.path} without a signature: ${ENDPOINT_AUTHORIZATION[name]}`, async () => {
    const target = api();
    const [path, body] = await prepare(target, name);
    const response = await call(target, endpoint.method, path, body, null);
    if (ENDPOINT_AUTHORIZATION[name] === 'PUBLIC') {
      assert.equal(response.status, 200);
    } else {
      assert.equal(response.status, 401);
      assert.equal(response.body.error.code, 'SIGNATURE_REQUIRED');
    }
    assertHarmless(response.body);
  });
}

test('there is a sample order for every lifecycle state, none with evidence', async () => {
  const target = api();
  for (const state of ORDER_STATES) {
    const id = `fixture-${state.toLowerCase().replaceAll('_', '-')}`;
    const { status, body } = await call(target, 'GET', `/orders/${id}`);
    assert.equal(status, 200);
    assert.equal(body.data.state, state);
    assert.equal(body.data.timeline.at(-1).state, state);
    assertHarmless(body);
  }
});

test('the fixture schema cannot express a payable address, transaction, receipt or refund', async () => {
  const { body } = await call(api(), 'GET', '/orders/fixture-completed');
  assert.ok(orderResponseSchema.safeParse(body).success);
  const tx = { transactionHash: bytes32, blockNumber: '1', finalized: true };
  for (const patch of [
    { predictedOrderAddress: order.recipient },
    { execution: tx },
    { refund: { leg: 'ORDER_BNB', amount: '1', transactionReference: bytes32, finalized: true } },
    { refund: { leg: 'ORDER_BNB', amount: '0', transactionReference: null, finalized: false } },
    {
      receipt: {
        transactionHash: bytes32,
        finalizedBlock: '1',
        recipient: order.recipient,
        tokenOut: order.tokenOut,
        receivedAmount: '1',
        protocolFee: '0',
      },
    },
    {
      funding: {
        provider: 'NEAR_INTENTS_1CLICK',
        swapType: 'EXACT_OUTPUT',
        depositAddress: 't1x',
        zecAmountZatoshis: '1',
        quoteExpiresAt: 1,
      },
    },
    {
      funding: {
        provider: 'DIRECT_TOKEN_TRANSFER',
        token: order.tokenIn,
        depositAddress: order.recipient,
        amount: '1',
      },
    },
    { eligibility: { status: 'PRECHECK_PASSED', rejectionCode: null, proofRevision: 1 } },
  ]) {
    const forged = { ...body, data: { ...body.data, ...patch } };
    // Well formed as such, so it is the fixture branch that refuses it.
    assert.equal(orderViewSchema.safeParse(forged.data).success, true, JSON.stringify(patch));
    assert.equal(orderResponseSchema.safeParse(forged).success, false, JSON.stringify(patch));
  }
  assert.equal(orderResponseSchema.safeParse({ ...body, canFund: true }).success, false);
  assert.equal(orderResponseSchema.safeParse({ ...body, canExecute: true }).success, false);
});

test('a fixture loan cannot carry calls to sign', async () => {
  const { body } = await call(api(), 'POST', '/loans', requests.borrow[1]);
  const response = ENDPOINTS.borrow.response;
  assert.ok(response.safeParse(body).success);
  const unsignedCalls = [{ chainId: '97', to: order.recipient, data: '0x', value: '0' }];
  assert.ok(unsignedCallSchema.safeParse(unsignedCalls[0]).success, 'refused for its shape alone');
  const forged = { ...body, data: { ...body.data, unsignedCalls } };
  assert.equal(response.safeParse(forged).success, false);
  const waived = { ...body, data: { ...body.data, waiverApplied: true } };
  assert.equal(response.safeParse(waived).success, false);
});

// ------------------------------------------------- ownership and resubmission

test('M3: the same order with another ZEC refund address is refused', async () => {
  const target = api();
  const first = await call(target, 'POST', '/orders', createBody);
  const again = await call(target, 'POST', '/orders', createBody);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body.data, first.body.data);

  const attack = { ...createBody, funding: { kind: 'ZEC_1CLICK', zcashRefundAddress: 'u1attacker' } };
  const refused = await call(target, 'POST', '/orders', attack);
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'FundingRequestConflict');
  assert.doesNotMatch(JSON.stringify(refused.body), /u1/);
  assertHarmless(refused.body);

  const taken = { ...createBody, owner: keyAddress(mallory) };
  const stolen = await call(target, 'POST', '/orders', taken, mallory);
  assert.equal(stolen.status, 409);
  assert.equal(stolen.body.error.code, 'FundingRequestConflict');
  const after = await call(target, 'GET', `/orders/${first.body.data.orderId}`);
  assert.deepEqual(after.body.data, first.body.data);
});

test('the response never repeats the owner or the ZEC refund address', async () => {
  const { body } = await call(api(), 'POST', '/orders', createBody);
  const text = JSON.stringify(body);
  assert.ok(!text.includes(ZCASH_REFUND));
  assert.ok(!text.includes(ALICE.slice(2)));
});

test('M4: only the owner can read an order or submit a proof for it', async () => {
  const target = api();
  const { body } = await call(target, 'POST', '/orders', createBody);
  const id = body.data.orderId;
  const proofBody = { proof, publicInputs: packProofInputs(order, '456') };
  const missing = await call(target, 'GET', '/orders/fixture-000000000000000000000000', undefined, mallory);
  for (const [method, path, data] of [
    ['GET', `/orders/${id}`, undefined],
    ['POST', `/orders/${id}/proof`, proofBody],
  ] as const) {
    const refused = await call(target, method, path, data, mallory);
    assert.equal(refused.status, 404);
    // Identical to an order that does not exist, so nothing is confirmed.
    assert.deepEqual(refused.body, missing.body);
    assert.equal((await call(target, method, path, data)).status, 200);
  }
});

test('M4: nobody can create an order in another name', async () => {
  const refused = await call(api(), 'POST', '/orders', createBody, mallory);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'WRONG_OWNER');
});

test('M4: forged, expired and changed signatures are refused', async () => {
  const target = api();
  for (const [headers, code] of [
    [{ [AUTH_HEADERS.caller]: keyAddress(mallory) }, 'WrongCaller'],
    [{ [AUTH_HEADERS.caller]: 'alice' }, 'InvalidCaller'],
    [{ [AUTH_HEADERS.signature]: '0x00' }, 'InvalidSignature'],
    [{ [AUTH_HEADERS.nonce]: bytes32 }, 'WrongCaller'],
    [{ [AUTH_HEADERS.expiresAt]: String(NOW - 1) }, 'RequestExpired'],
    [{ [AUTH_HEADERS.expiresAt]: String(NOW + 301) }, 'RequestExpiryTooFar'],
  ] as const) {
    const refused = await call(target, 'GET', '/orders/fixture-funded', undefined, alice, headers);
    assert.equal(refused.status, 401, code);
    assert.equal(refused.body.error.code, code);
  }
});

test('M4: a captured request cannot be sent twice', async () => {
  const target = api();
  const request = {
    caller: ALICE,
    audience: FIXTURE_AUDIENCE,
    method: 'GET',
    path: '/orders/fixture-funded',
    body: '',
    expiresAt: String(NOW + 60),
    nonce: bytes32 as `0x${string}`,
  };
  const send = () =>
    target.handle(
      new Request(`http://fixture.local${request.path}`, {
        headers: {
          [AUTH_HEADERS.caller]: request.caller,
          [AUTH_HEADERS.expiresAt]: request.expiresAt,
          [AUTH_HEADERS.nonce]: request.nonce,
          [AUTH_HEADERS.signature]: signDigest(apiRequestDigest(request), alice),
        },
      }),
    );
  assert.equal((await send()).status, 200);
  const replay = await send();
  assert.equal(replay.status, 401);
  assert.equal(((await replay.json()) as Loose).error.code, 'RequestReplayed');
});

test('created orders: duplicate nonce 409, and a proof does not advance the state', async () => {
  const target = api();
  const first = await call(target, 'POST', '/orders', createBody);
  const conflict = await call(target, 'POST', '/orders', {
    ...createBody,
    order: { ...order, minOutput: '1' + order.minOutput },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'DuplicateNonce');
  assertHarmless(conflict.body);

  const submitted = await call(target, 'POST', `/orders/${first.body.data.orderId}/proof`, {
    proof,
    publicInputs: packProofInputs(order, '456'),
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.data.state, 'AWAITING_ELIGIBILITY');
  assert.deepEqual(submitted.body.data.eligibility, {
    status: 'NOT_VERIFIED_FIXTURE',
    rejectionCode: null,
    proofRevision: 1,
  });
});

test('M5: a funded order accepts a replacement proof and keeps its commitment', async () => {
  const target = api();
  for (const state of ORDER_STATES) {
    const path = `/orders/fixture-${state.toLowerCase().replaceAll('_', '-')}`;
    const { data } = (await call(target, 'GET', path)).body;
    const send = (root: string) =>
      call(target, 'POST', `${path}/proof`, { proof, publicInputs: packProofInputs(data.order, root) });
    const first = await send('789');
    if (state !== 'AWAITING_ELIGIBILITY' && !PROOF_REPLACEMENT_STATES.includes(state)) {
      assert.equal(first.status, 409, state);
      assert.equal(first.body.error.code, 'ProofNotAccepted');
      continue;
    }
    assert.equal(first.status, 200, state);
    const { eligibility, ...rest } = first.body.data;
    const { eligibility: previous, ...unchanged } = data;
    assert.deepEqual(rest, unchanged);
    assert.equal(eligibility.proofRevision, previous.proofRevision + 1);
    // The same submission again changes nothing. Another root is a new revision.
    assert.deepEqual((await send('789')).body.data, first.body.data);
    const second = await send('790');
    assert.equal(second.body.data.eligibility.proofRevision, eligibility.proofRevision + 1);
  }
});

test('proof inputs for another order are refused', async () => {
  const target = api();
  const { body } = await call(target, 'POST', '/orders', createBody);
  const other = { ...order, recipient: `0x${'c4'.repeat(20)}` };
  const response = await call(target, 'POST', `/orders/${body.data.orderId}/proof`, {
    proof,
    publicInputs: packProofInputs(other, '456'),
  });
  assert.equal(response.status, 422);
  assert.equal(response.body.error.code, 'ProofInputMismatch');
});

test('L7: a SELL needs no Zcash address, and refunds only to the approved recipient', async () => {
  const sell = { ...sellOrder, refundTo: sellOrder.recipient };
  const body = { ...createBody, order: sell, funding: { kind: 'DIRECT_TOKEN' } };
  assert.equal((await call(api(), 'POST', '/orders', body)).status, 200);
  const elsewhere = { ...body, order: { ...sell, refundTo: `0x${'c4'.repeat(20)}` } };
  const refused = await call(api(), 'POST', '/orders', elsewhere);
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error.code, 'SellRefundNotRecipient');
  const withZec = { ...body, funding: createBody.funding };
  assert.equal((await call(api(), 'POST', '/orders', withZec)).status, 400);
});

test('M2: an order that expires too late or too soon is refused', async () => {
  for (const [expiry, code] of [
    [NOW + 86_401, 'ExpiryTooFar'],
    [NOW + 1_799, 'ExpiryTooSoon'],
  ] as const) {
    const body = { ...createBody, order: { ...order, expiry: String(expiry) } };
    const refused = await call(api(), 'POST', '/orders', body);
    assert.equal(refused.status, 422);
    assert.equal(refused.body.error.code, code);
  }
});

test('invalid requests are refused with a labelled error', async () => {
  const target = api();
  const cases: [string, string, unknown, number][] = [
    ['POST', '/orders', '{', 400],
    ['POST', '/orders', {}, 400],
    ['POST', '/orders', { ...createBody, order: { ...order, exactInput: 100 } }, 400],
    ['POST', '/orders', { ...createBody, order: { ...order, expiry: '0' } }, 400],
    [
      'POST',
      '/orders',
      { ...createBody, funding: { kind: 'ZEC_1CLICK', zcashRefundAddress: order.recipient } },
      400,
    ],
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
    const response = await call(target, method, path, body);
    assert.equal(response.status, status, `${method} ${path} ${JSON.stringify(response.body)}`);
    assertHarmless(response.body);
    assert.ok(response.body.error.code);
  }
});

// --------------------------------------------------------------- lending

test('a loan request with an eligibility claim still gets no waiver', async () => {
  const response = await call(api(), 'POST', '/loans', requests.borrow[1]);
  assert.equal(response.body.data.waiverApplied, false);
});

test('250 USDT: 1.25 fee from the disbursement, 248.75 received, 250 owed', async () => {
  const { body } = await call(api(), 'POST', '/loans/quote', quote);
  assert.deepEqual(body.data.standard, {
    principalOwed: '250000000000000000000',
    protocolFee: '1250000000000000000',
    netDisbursement: '248750000000000000000',
  });
  assert.deepEqual(body.data.withWaiver, {
    principalOwed: '250000000000000000000',
    protocolFee: '0',
    netDisbursement: '250000000000000000000',
  });
  assert.equal(body.data.loanTermsHash, loanTermsHash(body.data.terms));
});

test('H2: a flexible loan can be quoted, and it has no deadline', async () => {
  const { body } = await call(api(), 'POST', '/loans/quote', { ...quote, deadline: { kind: 'NONE' } });
  assert.equal(body.data.terms.deadlineKind, '0');
  assert.equal(body.data.terms.dueAt, '0');
  const market = { ...quote, deadline: { kind: 'MARKET_MATURITY', termSeconds: 1 } };
  assert.equal((await call(api(), 'POST', '/loans/quote', market)).status, 400);
});

test('lender routes act only for the signer', async () => {
  for (const path of ['/lender/supply', '/lender/withdraw']) {
    const refused = await call(api(), 'POST', path, requests.lenderSupply[1], mallory);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'WRONG_LENDER');
  }
});

test('a credit check needs consent, and withdrawing it does not touch borrowing', async () => {
  const target = api();
  const early = await call(target, 'POST', '/credit/eligibility', check);
  assert.equal(early.status, 409);
  assert.equal(early.body.error.code, 'CONSENT_REQUIRED');

  const granted = await call(target, 'POST', '/credit/consent', consent);
  assert.equal(granted.body.data.status, 'ACTIVE');
  const { body } = await call(target, 'POST', '/credit/eligibility', check);
  assert.equal(body.data.status, 'PENDING');

  const withdrawn = await call(target, 'POST', '/credit/consent', { ...consent, decision: 'WITHDRAW' });
  assert.equal(withdrawn.body.data.status, 'WITHDRAWN');
  assert.equal(withdrawn.body.data.affectsStandardBorrowing, false);
  const later = await call(target, 'GET', `/credit/eligibility/${body.data.requestId}`);
  assert.equal(later.body.data.status, 'REVOKED');
  // The reason is the market, never the credit decision.
  assert.equal(later.body.data.borrowingDisabledReason, 'MARKET_UNVERIFIED');
});

test('nobody else can use a borrower commitment or read its checks', async () => {
  const target = api();
  await call(target, 'POST', '/credit/consent', consent);
  const { body } = await call(target, 'POST', '/credit/eligibility', check);
  for (const [path, data] of [
    ['/credit/consent', { ...consent, decision: 'WITHDRAW' }],
    ['/credit/eligibility', check],
  ] as const) {
    const refused = await call(target, 'POST', path, data, mallory);
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.code, 'WRONG_BORROWER');
  }
  const read = await call(target, 'GET', `/credit/eligibility/${body.data.requestId}`, undefined, mallory);
  assert.equal(read.status, 404);
});
