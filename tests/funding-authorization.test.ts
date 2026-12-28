import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import {
  API_REQUEST_V1_TYPE,
  apiRequestDigest,
  assertRouteMatchesDirection,
  authenticateApiRequest,
  ENDPOINT_AUTHORIZATION,
  ENDPOINTS,
  FundingRequestRegistry,
  fundingRequestDigest,
  keccakUtf8,
  keyAddress,
  MAX_API_REQUEST_LIFETIME_SECONDS,
  orderCommitment,
  parseFundingRoute,
  PRINCIPALS,
  signDigest,
} from '@zwa/shared';
import type { ApiRequestV1, Hex } from '@zwa/shared';
import { loadVectors, rejectsWith } from './helpers.ts';

const [{ order: buy }, { order: sell }] = loadVectors('order-v1.json').valid;
const OWNER: Hex = `0x${'0a'.repeat(20)}`;
const zec = (zcashRefundAddress: string) => ({ kind: 'ZEC_1CLICK', zcashRefundAddress });
const HONEST = zec('u1fixturehonestrefundaddress');

// -------------------------------------------------------- funding request

test('the same order cannot be resubmitted with another refund address, route or owner', () => {
  const registry = new FundingRequestRegistry();
  const id = orderCommitment(buy);
  assert.equal(registry.claim(id, fundingRequestDigest(buy, OWNER, HONEST)), 'NEW');
  assert.equal(registry.claim(id, fundingRequestDigest(buy, OWNER, HONEST)), 'EXISTING');
  for (const digest of [
    fundingRequestDigest(buy, OWNER, zec('u1fixtureattackerrefundaddress')),
    fundingRequestDigest(buy, `0x${'0b'.repeat(20)}`, HONEST),
  ]) {
    rejectsWith('FundingRequestConflict', () => registry.claim(id, digest));
  }
  // The rejected attempts did not replace the original.
  assert.equal(registry.claim(id, fundingRequestDigest(buy, OWNER, HONEST)), 'EXISTING');
});

test('the digest covers the order, so a request cannot move to another order', () => {
  const other = { ...buy, nonce: `0x${'9f'.repeat(32)}` };
  assert.notEqual(
    fundingRequestDigest(buy, OWNER, HONEST),
    fundingRequestDigest(other, OWNER, HONEST),
  );
});

test('a BUY needs a Zcash refund address and a SELL must not carry one', () => {
  assertRouteMatchesDirection(buy, parseFundingRoute(HONEST));
  assertRouteMatchesDirection(sell, parseFundingRoute({ kind: 'DIRECT_TOKEN' }));
  rejectsWith('WrongFundingRoute', () => fundingRequestDigest(sell, OWNER, HONEST));
  rejectsWith('WrongFundingRoute', () => fundingRequestDigest(buy, OWNER, { kind: 'DIRECT_TOKEN' }));
});

test('malformed funding routes are refused', () => {
  for (const route of [
    null,
    'ZEC_1CLICK',
    { kind: 'ZEC' },
    { ...HONEST, note: 'x' },
    { kind: 'ZEC_1CLICK' },
    { kind: 'DIRECT_TOKEN', zcashRefundAddress: 'u1x' },
  ]) {
    rejectsWith('MalformedFundingRoute', () => parseFundingRoute(route));
  }
  for (const address of ['', buy.recipient, 'u1', 'bc1qxyz', 'u1 x', 'u1x\n', `u1${'a'.repeat(600)}`, 5]) {
    rejectsWith('InvalidZcashRefundAddress', () => parseFundingRoute(zec(address as string)));
  }
});

// ---------------------------------------------------------- authorization

// Ephemeral keys, generated per run and never written anywhere.
const key = secp256k1.utils.randomSecretKey();
const strangerKey = secp256k1.utils.randomSecretKey();
const NOW = 1_800_000_000n;
const request: ApiRequestV1 = {
  caller: keyAddress(key),
  audience: 'https://api.example',
  method: 'POST',
  path: '/orders/abc/proof',
  body: '{"a":1}',
  expiresAt: (NOW + 60n).toString(),
  nonce: `0x${'11'.repeat(32)}`,
};
const signed = signDigest(apiRequestDigest(request), key);
const nonces = () => {
  const used = new Set<string>();
  return (caller: Hex, nonce: Hex) => {
    const id = caller + nonce;
    return used.has(id) ? false : (used.add(id), true);
  };
};
const context = (now = NOW) => ({ now, useNonce: nonces() });

test('a signed request is accepted once', () => {
  const ctx = context();
  assert.equal(authenticateApiRequest(request, signed, ctx), request.caller);
  rejectsWith('RequestReplayed', () => authenticateApiRequest(request, signed, ctx));
});

test('a signature covers every part of the request', () => {
  const changes: Partial<ApiRequestV1>[] = [
    { audience: 'https://evil.example' },
    { method: 'GET' },
    { path: '/orders/other/proof' },
    { body: '{"a":2}' },
    { expiresAt: (NOW + 61n).toString() },
    { nonce: `0x${'12'.repeat(32)}` },
    { caller: keyAddress(strangerKey) },
  ];
  assert.equal(changes.length, Object.keys(request).length);
  for (const change of changes) {
    rejectsWith('WrongCaller', () =>
      authenticateApiRequest({ ...request, ...change }, signed, context()),
    );
  }
});

test('requests expire, and cannot be valid for long', () => {
  authenticateApiRequest(request, signed, context(NOW + 60n));
  rejectsWith('RequestExpired', () => authenticateApiRequest(request, signed, context(NOW + 61n)));
  const far = { ...request, expiresAt: (NOW + MAX_API_REQUEST_LIFETIME_SECONDS + 1n).toString() };
  rejectsWith('RequestExpiryTooFar', () =>
    authenticateApiRequest(far, signDigest(apiRequestDigest(far), key), context()),
  );
});

test('a request that fails authentication does not consume a nonce', () => {
  const ctx = context();
  rejectsWith('WrongCaller', () =>
    authenticateApiRequest({ ...request, body: 'x' }, signed, ctx),
  );
  rejectsWith('InvalidSignature', () => authenticateApiRequest(request, '0x', ctx));
  assert.equal(authenticateApiRequest(request, signed, ctx), request.caller);
});

test('a nonce store that fails or answers loosely rejects the request', () => {
  for (const useNonce of [() => undefined, () => 1, () => 'yes'] as unknown as (() => boolean)[]) {
    rejectsWith('RequestReplayed', () =>
      authenticateApiRequest(request, signed, { now: NOW, useNonce }),
    );
  }
});

test('the request type string is the documented one', () => {
  assert.equal(
    API_REQUEST_V1_TYPE,
    'ZWAApiRequestV1(address caller,bytes32 audience,bytes32 action,bytes32 bodyHash,uint64 expiresAt,bytes32 nonce)',
  );
  assert.match(keccakUtf8(API_REQUEST_V1_TYPE), /^0x[0-9a-f]{64}$/);
});

test('every route has a principal, and private routes are never public', () => {
  assert.deepEqual(Object.keys(ENDPOINT_AUTHORIZATION).sort(), Object.keys(ENDPOINTS).sort());
  for (const principal of Object.values(ENDPOINT_AUTHORIZATION)) {
    assert.ok(PRINCIPALS.includes(principal));
  }
  const publicRoutes = Object.entries(ENDPOINT_AUTHORIZATION)
    .filter(([, principal]) => principal === 'PUBLIC')
    .map(([name]) => name);
  assert.deepEqual(publicRoutes, ['listMarkets', 'listCredentialLeaves', 'quoteLoan']);
  for (const name of ['createOrder', 'submitProof', 'getOrder'] as const) {
    assert.equal(ENDPOINT_AUTHORIZATION[name], 'ORDER_OWNER');
  }
  for (const name of ['creditConsent', 'requestCreditEligibility', 'creditEligibility'] as const) {
    assert.equal(ENDPOINT_AUTHORIZATION[name], 'BORROWER');
  }
});
