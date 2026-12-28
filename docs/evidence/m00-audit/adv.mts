import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as z from '/private/tmp/claude-501/s/731732943717/scratchpad/audit/clean/shared/src/index.ts';
import { creditOracle } from '/private/tmp/claude-501/s/731732943717/scratchpad/audit/clean/tests/reference/credit-oracle.ts';
import { createFixtureApi } from '/private/tmp/claude-501/s/731732943717/scratchpad/audit/clean/service/src/fixture-api.ts';
const V = (n) => JSON.parse(readFileSync('/private/tmp/claude-501/s/731732943717/scratchpad/audit/clean/shared/vectors/' + n, 'utf8'));
const { secp256k1 } = await import('/private/tmp/claude-501/s/731732943717/scratchpad/audit/clean/node_modules/@noble/curves/secp256k1.js');
const O = V('order-v1.json'), C = V('credit-v1.json');
const buy = O.valid[0].order, sell = O.valid[1].order;
const t = (f) => { try { const r = f(); return typeof r === 'bigint' ? r.toString() : JSON.stringify(r) ?? 'ok'; } catch (e) { return 'REJECT ' + e.message; } };
const log = (a, b) => console.log(a.padEnd(74), '=>', b);
const E18 = 10n ** 18n;

console.log('## A. SELL fee ceiling versus price improvement');
for (const g of [100n * E18, 100n * E18 + 500n, 101n * E18, 110n * E18]) log(`sell gross=${g} (minOutput 99e18, maxFee 0.2e18)`, t(() => z.sellFee(sell, g)));

console.log('## B. expiry');
log('expiry = 2^64-1 accepted', t(() => z.orderCommitment({ ...buy, expiry: z.UINT64_MAX.toString() })));
log('  expired in year 9999?', t(() => z.isOrderExpired({ ...buy, expiry: z.UINT64_MAX.toString() }, 253402300799n)));

console.log('## C. loan due date');
log('LoanTerms dueAt=0', t(() => z.loanTermsHash({ ...C.terms, dueAt: '0' })));
const oc = C.records[0].record.outcome;
for (const k of ['1', '2', '3', '4']) log(`LoanOutcome outcome=${k} dueAt=0`, t(() => z.loanOutcomeDigest({ ...oc, outcome: k, dueAt: '0' })).slice(0, 60));
log('outcome fields', z.LOAN_OUTCOME_V1_FIELDS.join(','));
log('snapshot fields', z.REPAYMENT_SNAPSHOT_V1_FIELDS.join(','));

console.log('## D. snapshot acceptance');
const key = secp256k1.utils.randomSecretKey();
const issuer = '0x' + z.keccak(secp256k1.getPublicKey(key, false).slice(1)).slice(-40);
const sign = (d) => { const b = secp256k1.sign(z.fromHex(d), key, { prehash: false, format: 'recovered' }); return z.toHex(Uint8Array.from([...b.slice(1), 27 + b[0]])); };
const good = C.records.map((v) => v.record);
const headOf = (rs) => rs.reduce((h, r) => z.nextHistoryHead(h, z.loanOutcomeDigest(r.outcome)), z.EMPTY_HISTORY_HEAD);
const run = (rs, patch = {}, ctx = {}) => {
  const s = { ...C.snapshot, recordCount: String(rs.length), historyHead: headOf(rs), recordsDigest: z.recordsDigest(rs), ...patch };
  return z.verifyRepaymentSnapshot({ snapshot: s, records: rs, signature: sign(z.repaymentSnapshotDigest(s)) }, {
    consumerChainId: s.consumerChainId, consumerContract: s.consumerContract, authorizedIssuers: [issuer],
    approvedSources: [{ chainId: s.sourceChainId, contract: s.sourceContract, principalToken: oc.principalToken, principalDecimals: 18 }],
    policyVersion: '1', lastSnapshotVersion: 6n, sourceHistory: { count: BigInt(rs.length), head: headOf(rs) }, ...ctx });
};
const verdict = (v) => { const q = v.filter((x) => x.qualifying); return creditOracle(BigInt(q.filter((x) => x.record.outcome.outcome === '1').length), BigInt(q.length)); };
log('baseline accepted', t(() => run(good).length));
const h32 = (s) => z.keccakUtf8(s);
log('issuer invents every txHash/blockHash/logIndex/recordVersion', t(() => run(good.map((r, i) => ({ ...r, transactionHash: h32('fake' + i), blockHash: h32('nope'), logIndex: String(900 + i), recordVersion: '999' }))).length + ' accepted'));
log('issuer claims finalizedBlockNumber=2^64-1, records at block 2^64-2', t(() => run(good.map((r) => ({ ...r, blockNumber: (z.UINT64_MAX - 1n).toString() })), { finalizedBlockNumber: z.UINT64_MAX.toString() }).length + ' accepted'));
log('issuedAt=1 (1970) and issuedAt=2^64-1', t(() => [run(good, { issuedAt: '1' }).length, run(good, { issuedAt: z.UINT64_MAX.toString() }).length]));
log('honest complete history containing one loan in another token', t(() => run([...good.slice(0, 3), { ...good[3], outcome: { ...good[3].outcome, principalToken: '0x' + 'a9'.repeat(20) } }])));
const mk = (i, kind, p) => ({ ...good[0], blockNumber: String(5000 + i), transactionHash: h32('t' + i), outcome: { ...oc, loanId: h32('l' + i), principal: p.toString(), outcome: kind, sequence: String(i + 1), closedAt: kind === '1' ? '1789999999' : '1790000001' } });
const fifty = [...Array(50)].map((_, i) => mk(i, '3', 100n * E18 - 1n));
log('50 DEFAULTs just under 100 USDT + 3 on-time 100 USDT loans', t(() => verdict(run([...fifty, mk(50, '1', 100n * E18), mk(51, '1', 100n * E18), mk(52, '1', 100n * E18)]))));
log('1 DEFAULT of 1,000,000 USDT + 4 on-time 100 USDT loans', t(() => verdict(run([mk(0, '3', 10n ** 24n), ...[1, 2, 3, 4].map((i) => mk(i, '1', 100n * E18))]))));

console.log('## E. waiver binding / replay');
const req = (p = {}) => ({ result: C.result, authenticity: 'VERIFIED', terms: C.terms, expected: { borrowerCommitment: C.result.borrowerCommitment, sourceChainId: '97', sourceContract: C.result.sourceContract, sourceRecordVersion: '7', sourceHistoryHead: C.result.sourceHistoryHead, policyVersion: '1', destinationChainId: '97', destinationVerifier: C.result.destinationVerifier }, now: 1790000000n, isNonceUsed: () => false, ...p });
log('baseline', t(() => z.evaluateWaiver(req())));
const bump = (v) => v.startsWith('0x') ? '0x' + (BigInt(v) ^ 1n).toString(16).padStart(v.length - 2, '0') : (BigInt(v) + 1n).toString();
for (const k of z.LOAN_TERMS_V1_FIELDS) log(`replay result on terms with changed ${k}`, t(() => z.evaluateWaiver(req({ terms: { ...C.terms, [k]: bump(C.terms[k]) } }))));
for (const k of Object.keys(req().expected)) log(`consumer expects different ${k}`, t(() => z.evaluateWaiver(req({ expected: { ...req().expected, [k]: bump(req().expected[k]) } }))));
const t56 = { ...C.terms, chainId: '56' };
log('terms on chain 56, destinationChainId 97 (hash matches)', t(() => z.evaluateWaiver(req({ terms: t56, result: { ...C.result, loanTermsHash: z.loanTermsHash(t56) } }))));
log('now == result.expiry', t(() => z.evaluateWaiver(req({ now: BigInt(C.result.expiry) }))));

console.log('## F. order state and 1Click');
for (const s of ['AWAITING_ELIGIBILITY', 'EXPIRED', 'REFUNDED', 'FAILED', 'COMPLETED', 'FUNDED']) for (const c of ['KNOWN_DEPOSIT_TX', 'PROCESSING', 'REFUNDED', 'FAILED']) { const r = t(() => z.transition(s, z.oneClickStatusToEvent(c))); if (r.startsWith('REJECT')) log(`${s} + 1Click ${c}`, r); }

console.log('## G. API');
const api = createFixtureApi();
const call = async (m, p, b) => { const r = await api.handle(new Request('http://x' + p, { method: m, ...(b ? { body: JSON.stringify(b) } : {}) })); return { s: r.status, b: await r.json() }; };
const body = { schema: 'zwa.order.v1', order: buy, zcashRefundAddress: 'u1victimaddress' };
const a1 = await call('POST', '/orders', body), a2 = await call('POST', '/orders', { ...body, zcashRefundAddress: 'u1attackeraddress' });
log('same order, different ZEC refund address', `${a2.s} same order: ${a1.b.data.orderId === a2.b.data.orderId}; any refund address in response: ${JSON.stringify(a2.b).includes('u1')}`);
const { zcashRefundAddress, ...noZ } = body;
log('SELL order without a ZEC refund address', JSON.stringify((await call('POST', '/orders', { ...noZ, order: sell })).b.error));
const funded = (await call('GET', '/orders/fixture-funded')).b.data;
log('replacement proof for a FUNDED order (root rotated)', JSON.stringify((await call('POST', '/orders/fixture-funded/proof', { proof: '0x' + '00'.repeat(256), publicInputs: z.packProofInputs(funded.order, '456') })).b.error));
const live = (d, f = {}) => z.orderResponseSchema.safeParse({ mode: 'LIVE', canFund: false, canExecute: false, ...f, data: { orderId: 'x', schema: 'zwa.order.v1', order: buy, orderCommitment: O.valid[0].commitment, state: 'AWAITING_ELIGIBILITY', eligibility: { status: 'NOT_SUBMITTED', rejectionCode: null }, timeline: [], predictedOrderAddress: null, funding: null, execution: null, refund: null, receipt: null, ...d } }).success;
const fund = { provider: 'NEAR_INTENTS_1CLICK', swapType: 'EXACT_OUTPUT', depositAddress: 't1x', zecAmountZatoshis: '1', quoteExpiresAt: 1 };
log('LIVE COMPLETED, no execution, no receipt', live({ state: 'COMPLETED' }));
log('LIVE COMPLETED, execution.finalized=false', live({ state: 'COMPLETED', execution: { transactionHash: '0x' + '00'.repeat(32), blockNumber: '0', finalized: false } }));
log('LIVE eligibility REJECTED, canFund=true, funding shown', live({ eligibility: { status: 'REJECTED', rejectionCode: 'x' }, funding: fund }, { canFund: true }));
log('LIVE orderCommitment that is not the hash of order', live({ orderCommitment: '0x' + '11'.repeat(32) }));
const ce = (m) => z.creditEligibilityResponseSchema.safeParse({ mode: 'LIVE', canFund: false, canExecute: false, data: { requestId: 'x', status: 'READY', eligible: true, waiverAvailable: true, standardBorrowingAvailable: true, ...m } }).success;
log('LIVE credit view with standardBorrowingAvailable=false (market paused)', ce({ standardBorrowingAvailable: false }));
log('LIVE credit view with standardBorrowingAvailable=true', ce({}));
console.log('## H. decimals');
for (const d of [0, 6, 8, 18, 30, 31, 6.5]) log(`100 whole tokens at ${d} decimals`, t(() => z.minQualifyingPrincipal(d)));
for (const d of [6, 8, 18]) { const a = 250n * 10n ** BigInt(d); log(`250-token loan fee at ${d} decimals`, t(() => z.protocolFee(a, 50n))); }
