/**
 * Generate shared/vectors/*.json, or verify them with --check.
 *
 * TypeScript writes the digests; Solidity (forge) and cast recompute them
 * independently. Expected errors, fees and credit outcomes are literals typed
 * in by hand, so they test the implementation rather than restate it.
 *
 * All addresses, roots and identifiers are synthetic. Never send funds to them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  BN254_SCALAR_FIELD,
  eligibilityResultDigest,
  EMPTY_HISTORY_HEAD,
  encodeOrder,
  fromHex,
  HISTORY_HEAD_V1_TYPEHASH,
  keccak,
  keccakUtf8,
  LOAN_OUTCOME_V1_TYPEHASH,
  LOAN_TERMS_V1_TYPEHASH,
  loanOutcomeDigest,
  loanTermsHash,
  ELIGIBILITY_RESULT_V1_TYPEHASH,
  nextHistoryHead,
  ORDER_V1_FIELDS,
  ORDER_V1_SCHEMA,
  ORDER_V1_TYPE,
  ORDER_V1_TYPEHASH,
  orderCommitment,
  packProofInputs,
  predictOrderAddress,
  PROOF_INPUT_NAMES,
  recordsDigest,
  REPAYMENT_RECORD_V1_TYPEHASH,
  REPAYMENT_SNAPSHOT_V1_TYPEHASH,
  repaymentRecordDigest,
  repaymentSnapshotDigest,
  toHex,
  UINT128_MAX,
  UINT256_MAX,
  UINT64_MAX,
} from '@zwa/shared';
import type { Hex, OrderV1 } from '@zwa/shared';

const EVIDENCE = 'SYNTHETIC_TEST_VECTOR';
const address = (byte: string): Hex => `0x${byte.repeat(20)}`;
const bytes32 = (byte: string): Hex => `0x${byte.repeat(32)}`;
const lowAddress = (n: number): Hex => `0x${n.toString(16).padStart(40, '0')}`;
const fieldElement = (label: string) =>
  (BigInt(keccakUtf8(label)) % BN254_SCALAR_FIELD).toString();
const E18 = 10n ** 18n;

// ------------------------------------------------------------------ orders

const base: OrderV1 = {
  chainId: '97',
  factory: address('fa'),
  direction: '0',
  tokenIn: address('a1'),
  tokenOut: address('b2'),
  exactInput: (100n * E18).toString(),
  minOutput: (E18 / 2n).toString(),
  maxFee: (E18 / 5n).toString(),
  recipient: address('c3'),
  refundTo: address('d4'),
  expiry: '1800000000',
  nonce: bytes32('10'),
  policyRoot: fieldElement('zwa-fixture-policy-root'),
  policyVersion: '1',
};

const validOrders: { name: string; order: OrderV1 }[] = [
  { name: 'buy', order: base },
  {
    name: 'sell',
    order: {
      ...base,
      direction: '1',
      tokenIn: base.tokenOut,
      tokenOut: base.tokenIn,
      exactInput: (E18 / 2n).toString(),
      minOutput: (99n * E18).toString(),
      nonce: bytes32('11'),
    },
  },
  { name: 'buy-bnb-mainnet-chain-id', order: { ...base, chainId: '56' } },
  {
    name: 'every-field-at-maximum',
    order: {
      ...base,
      chainId: UINT256_MAX.toString(),
      exactInput: UINT128_MAX.toString(),
      minOutput: UINT128_MAX.toString(),
      maxFee: (UINT128_MAX - 1n).toString(),
      expiry: UINT64_MAX.toString(),
      nonce: bytes32('ff'),
      policyRoot: (BN254_SCALAR_FIELD - 1n).toString(),
      policyVersion: UINT64_MAX.toString(),
    },
  },
  {
    name: 'every-field-at-minimum',
    order: {
      ...base,
      chainId: '1',
      exactInput: '1',
      minOutput: '1',
      maxFee: '0',
      expiry: '1',
      nonce: `0x${'1'.padStart(64, '0')}`,
      policyRoot: '1',
      policyVersion: '1',
    },
  },
  {
    // The exact order published in ZWA_BNB_M00_Development_Starter.zip.
    name: 'starter-candidate-compatibility',
    order: {
      chainId: '97',
      factory: lowAddress(1),
      direction: '0',
      tokenIn: lowAddress(2),
      tokenOut: lowAddress(3),
      exactInput: '100000000',
      minOutput: '1000000',
      maxFee: '200000',
      recipient: lowAddress(4),
      refundTo: lowAddress(5),
      expiry: '1800000000',
      nonce: bytes32('10'),
      policyRoot: '123',
      policyVersion: '1',
    },
  },
];

const mutatedValue: Record<(typeof ORDER_V1_FIELDS)[number], string> = {
  chainId: '56',
  factory: address('fb'),
  direction: '1',
  tokenIn: address('a2'),
  tokenOut: address('b3'),
  exactInput: (100n * E18 + 1n).toString(),
  minOutput: (E18 / 2n + 1n).toString(),
  maxFee: (E18 / 5n + 1n).toString(),
  recipient: address('c4'),
  refundTo: address('d5'),
  expiry: '1800000001',
  nonce: bytes32('12'),
  policyRoot: fieldElement('zwa-fixture-other-policy-root'),
  policyVersion: '2',
};

const zeroAddress = lowAddress(0);
/** solidity: false when the ABI type itself cannot represent the value. */
const invalidOrders: {
  name: string;
  patch: Record<string, unknown>;
  error: string;
  solidity: boolean;
}[] = [
  { name: 'zero chain id', patch: { chainId: '0' }, error: 'InvalidChainId', solidity: true },
  {
    name: 'chain id 2^256',
    patch: { chainId: (UINT256_MAX + 1n).toString() },
    error: 'InvalidChainId',
    solidity: false,
  },
  { name: 'zero factory', patch: { factory: zeroAddress }, error: 'InvalidFactory', solidity: true },
  { name: 'direction 2', patch: { direction: '2' }, error: 'InvalidDirection', solidity: true },
  { name: 'zero tokenIn', patch: { tokenIn: zeroAddress }, error: 'InvalidToken', solidity: true },
  { name: 'zero tokenOut', patch: { tokenOut: zeroAddress }, error: 'InvalidToken', solidity: true },
  {
    name: 'identical tokens',
    patch: { tokenOut: base.tokenIn },
    error: 'IdenticalTokens',
    solidity: true,
  },
  { name: 'zero input', patch: { exactInput: '0' }, error: 'InvalidExactInput', solidity: true },
  {
    name: 'input 2^128',
    patch: { exactInput: (UINT128_MAX + 1n).toString() },
    error: 'InvalidExactInput',
    solidity: true,
  },
  {
    name: 'input 2^256',
    patch: { exactInput: (UINT256_MAX + 1n).toString() },
    error: 'InvalidExactInput',
    solidity: false,
  },
  { name: 'zero min output', patch: { minOutput: '0' }, error: 'InvalidMinOutput', solidity: true },
  {
    name: 'min output 2^128',
    patch: { minOutput: (UINT128_MAX + 1n).toString() },
    error: 'InvalidMinOutput',
    solidity: true,
  },
  {
    name: 'buy fee equal to input',
    patch: { maxFee: base.exactInput },
    error: 'InvalidMaxFee',
    solidity: true,
  },
  {
    name: 'sell fee equal to min output',
    patch: { direction: '1', maxFee: base.minOutput },
    error: 'InvalidMaxFee',
    solidity: true,
  },
  {
    name: 'zero recipient',
    patch: { recipient: zeroAddress },
    error: 'InvalidRecipient',
    solidity: true,
  },
  {
    name: 'recipient is factory',
    patch: { recipient: base.factory },
    error: 'InvalidRecipient',
    solidity: true,
  },
  {
    name: 'recipient is output token',
    patch: { recipient: base.tokenOut },
    error: 'InvalidRecipient',
    solidity: true,
  },
  {
    name: 'zero refund address',
    patch: { refundTo: zeroAddress },
    error: 'InvalidRefundAddress',
    solidity: true,
  },
  {
    name: 'refund address is input token',
    patch: { refundTo: base.tokenIn },
    error: 'InvalidRefundAddress',
    solidity: true,
  },
  { name: 'zero expiry', patch: { expiry: '0' }, error: 'InvalidExpiry', solidity: true },
  {
    name: 'expiry 2^64',
    patch: { expiry: (UINT64_MAX + 1n).toString() },
    error: 'InvalidExpiry',
    solidity: false,
  },
  { name: 'zero nonce', patch: { nonce: bytes32('00') }, error: 'InvalidNonce', solidity: true },
  { name: 'zero policy root', patch: { policyRoot: '0' }, error: 'InvalidPolicyRoot', solidity: true },
  {
    name: 'policy root equal to field modulus',
    patch: { policyRoot: BN254_SCALAR_FIELD.toString() },
    error: 'InvalidPolicyRoot',
    solidity: true,
  },
  {
    name: 'zero policy version',
    patch: { policyVersion: '0' },
    error: 'InvalidPolicyVersion',
    solidity: true,
  },
];

const orderVectors = {
  schema: ORDER_V1_SCHEMA,
  evidence: EVIDENCE,
  typeString: ORDER_V1_TYPE,
  typeHash: ORDER_V1_TYPEHASH,
  fieldOrder: ORDER_V1_FIELDS,
  valid: validOrders.map(({ name, order }) => ({
    name,
    order,
    encoded: toHex(encodeOrder(order)),
    commitment: orderCommitment(order),
  })),
  mutations: ORDER_V1_FIELDS.map((field) => {
    const order = { ...base, [field]: mutatedValue[field] };
    return { field, order, commitment: orderCommitment(order) };
  }),
  invalid: invalidOrders.map(({ name, patch, error, solidity }) => ({
    name,
    solidity,
    expectedError: error,
    order: { ...base, ...patch },
  })),
};

// ----------------------------------------------------------------- CREATE2

/**
 * Hand-assembled init code whose runtime returns 42. Compiler-independent, so
 * the vector is stable. NOT the production order contract's init code.
 */
const PROBE_INIT_CODE: Hex = '0x600a600c600039600a6000f3602a60005260206000f3';
const probeInitCodeHash = keccak(fromHex(PROBE_INIT_CODE));
const eip1014 = (deployer: string, salt: string, initCode: string, expected: string) => ({
  deployer: `0x${deployer}`,
  salt: `0x${salt.padStart(64, '0')}`,
  initCode,
  initCodeHash: keccak(fromHex(initCode as Hex)),
  expected: expected.toLowerCase(),
});

const create2Vectors = {
  schema: 'zwa.order-address.v1',
  evidence: EVIDENCE,
  notice: 'Probe init code only. The production init-code hash is published by V03.',
  // Expected values copied from https://eips.ethereum.org/EIPS/eip-1014
  eip1014: [
    eip1014('00'.repeat(20), '', '0x00', '0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38'),
    eip1014(
      `deadbeef${'00'.repeat(16)}`,
      '',
      '0x00',
      '0xB928f69Bb1D91Cd65274e3c79d8986362984fDA3',
    ),
    eip1014(
      `deadbeef${'00'.repeat(16)}`,
      `feed${'00'.repeat(18)}`,
      '0x00',
      '0xD04116cDd17beBE565EB2422F2497E06cC1C9833',
    ),
    eip1014('00'.repeat(20), '', '0xdeadbeef', '0x70f2b2914A2a4b783FaEFb75f459A580616Fcb5e'),
    eip1014(
      `${'00'.repeat(16)}deadbeef`,
      'cafebabe',
      '0xdeadbeef',
      '0x60f3f640a8508fC6a86d45DF051962668E1e8AC7',
    ),
    eip1014(
      `${'00'.repeat(16)}deadbeef`,
      'cafebabe',
      `0x${'deadbeef'.repeat(11)}`,
      '0x1d8bfDC5D46DC4f61D6b6115972536eBE6A8854C',
    ),
  ],
  probeInitCode: PROBE_INIT_CODE,
  probeInitCodeHash,
  orders: validOrders.map(({ name, order }) => ({
    name,
    factory: order.factory,
    commitment: orderCommitment(order),
    predicted: predictOrderAddress(order, probeInitCodeHash),
  })),
};

// ------------------------------------------------------------ proof inputs

const credentialRoot = fieldElement('zwa-fixture-credential-root');
const proofInputVectors = {
  schema: 'zwa.eligibility-inputs.v1',
  evidence: EVIDENCE,
  notice: 'Public-input packing only. No proof, proving key or verifier exists in M00.',
  names: PROOF_INPUT_NAMES,
  credentialRoot,
  orders: validOrders.map(({ name, order }) => ({
    name,
    commitment: orderCommitment(order),
    inputs: packProofInputs(order, credentialRoot),
  })),
};

// ------------------------------------------------------------------ credit

const lendingContract = address('1e');
const borrowerCommitment = bytes32('b0');
const outcome = (sequence: number, kind: string, principal: bigint) => ({
  sourceChainId: '97',
  sourceContract: lendingContract,
  loanId: keccakUtf8(`zwa-fixture-loan-${sequence}`),
  borrowerCommitment,
  principalToken: base.tokenIn,
  principal: principal.toString(),
  outcome: kind,
  dueAt: '1790000000',
  closedAt: kind === '1' ? '1789999999' : '1790000001',
  sequence: sequence.toString(),
});
const records = [
  outcome(1, '1', 100n * E18),
  outcome(2, '2', 250n * E18),
  outcome(3, '3', 100n * E18 - 1n),
  outcome(4, '4', 400n * E18),
].map((o, i) => ({
  outcome: o,
  blockNumber: String(5000 + i * 10),
  blockHash: keccakUtf8(`zwa-fixture-block-${i}`),
  transactionHash: keccakUtf8(`zwa-fixture-not-a-real-transaction-${i}`),
  logIndex: String(i),
  recordVersion: '1',
  policyVersion: '1',
}));
let head = EMPTY_HISTORY_HEAD;
const recordVectors = records.map((record) => {
  const outcomeDigest = loanOutcomeDigest(record.outcome);
  head = nextHistoryHead(head, outcomeDigest);
  return { record, outcomeDigest, recordDigest: repaymentRecordDigest(record), headAfter: head };
});
const snapshot = {
  consumerChainId: '97',
  consumerContract: address('c0'),
  sourceChainId: '97',
  sourceContract: lendingContract,
  borrowerCommitment,
  snapshotVersion: '7',
  policyVersion: '1',
  recordCount: String(records.length),
  historyHead: head,
  recordsDigest: recordsDigest(records),
  finalizedBlockNumber: '6000',
  finalizedBlockHash: keccakUtf8('zwa-fixture-finalized-block'),
  issuedAt: '1790000100',
};
const terms = {
  chainId: '97',
  lender: lendingContract,
  offerId: keccakUtf8('zwa-fixture-offer'),
  marketId: keccakUtf8('zwa-fixture-market'),
  borrower: base.recipient,
  collateralToken: base.tokenOut,
  collateralAmount: (2n * E18).toString(),
  loanToken: base.tokenIn,
  principal: (250n * E18).toString(),
  protocolFeeBps: '50',
  dueAt: '1795000000',
  offerExpiry: '1790003600',
};
const result = {
  borrowerCommitment,
  offerId: terms.offerId,
  loanTermsHash: loanTermsHash(terms),
  sourceChainId: '97',
  sourceContract: lendingContract,
  sourceRecordVersion: snapshot.snapshotVersion,
  sourceHistoryHead: snapshot.historyHead,
  policyVersion: '1',
  destinationChainId: '97',
  destinationVerifier: address('e5'),
  nonce: bytes32('77'),
  expiry: '1790003600',
  eligible: true,
};

const creditVectors = {
  schema: 'zwa.credit.v1',
  evidence: EVIDENCE,
  typeHashes: {
    loanOutcome: LOAN_OUTCOME_V1_TYPEHASH,
    historyHead: HISTORY_HEAD_V1_TYPEHASH,
    repaymentRecord: REPAYMENT_RECORD_V1_TYPEHASH,
    repaymentSnapshot: REPAYMENT_SNAPSHOT_V1_TYPEHASH,
    loanTerms: LOAN_TERMS_V1_TYPEHASH,
    eligibilityResult: ELIGIBILITY_RESULT_V1_TYPEHASH,
  },
  records: recordVectors,
  snapshot,
  snapshotDigest: repaymentSnapshotDigest(snapshot),
  terms,
  termsHash: loanTermsHash(terms),
  result,
  resultDigest: eligibilityResultDigest(result),
  // Expected column written by hand from the policy, not computed.
  thresholds: [
    { onTime: 0, total: 0, expected: 'INSUFFICIENT_HISTORY' },
    { onTime: 2, total: 2, expected: 'INSUFFICIENT_HISTORY' },
    { onTime: 3, total: 3, expected: 'ELIGIBLE' },
    { onTime: 0, total: 3, expected: 'INELIGIBLE' },
    { onTime: 3, total: 4, expected: 'INELIGIBLE' },
    { onTime: 4, total: 5, expected: 'ELIGIBLE' },
    { onTime: 79, total: 100, expected: 'INELIGIBLE' },
    { onTime: 80, total: 100, expected: 'ELIGIBLE' },
    { onTime: 799_999, total: 1_000_000, expected: 'INELIGIBLE' },
    { onTime: 800_000, total: 1_000_000, expected: 'ELIGIBLE' },
  ],
  principalThresholds: [
    { decimals: 18, principal: '100000000000000000000', qualifying: true },
    { decimals: 18, principal: '99999999999999999999', qualifying: false },
    { decimals: 6, principal: '100000000', qualifying: true },
    { decimals: 6, principal: '99999999', qualifying: false },
    // A 6-decimal amount misread as 18 decimals must not qualify.
    { decimals: 18, principal: '100000000', qualifying: false },
  ],
};

// -------------------------------------------------------------------- fees

const feeVectors = {
  schema: 'zwa.fees.v1',
  evidence: EVIDENCE,
  tradeFeeBps: 20,
  loanFeeBps: 50,
  // Expected column written by hand.
  cases: [
    { name: '250 USDT loan at 0.50%', amount: '250000000000000000000', bps: 50, fee: '1250000000000000000' },
    { name: '100 USDT trade at 0.20%', amount: '100000000000000000000', bps: 20, fee: '200000000000000000' },
    { name: 'rounds down to zero', amount: '199', bps: 50, fee: '0' },
    { name: 'first nonzero unit', amount: '200', bps: 50, fee: '1' },
    { name: 'rounds down', amount: '399', bps: 50, fee: '1' },
    { name: 'zero amount', amount: '0', bps: 50, fee: '0' },
    { name: 'zero rate', amount: '250000000000000000000', bps: 0, fee: '0' },
    {
      name: 'largest amount at 100%',
      amount: '340282366920938463463374607431768211455',
      bps: 10000,
      fee: '340282366920938463463374607431768211455',
    },
  ],
};

// ------------------------------------------------------------------ output

const files: Record<string, unknown> = {
  'order-v1.json': orderVectors,
  'create2-v1.json': create2Vectors,
  'proof-inputs-v1.json': proofInputVectors,
  'credit-v1.json': creditVectors,
  'fees-v1.json': feeVectors,
};
const check = process.argv.includes('--check');
let stale = 0;
for (const [name, value] of Object.entries(files)) {
  const path = new URL(`../shared/vectors/${name}`, import.meta.url);
  const text = `${JSON.stringify(value, null, 2)}\n`;
  if (!check) {
    writeFileSync(path, text);
    console.log(`wrote ${name}`);
  } else if (readFileSync(path, 'utf8') === text) {
    console.log(`ok    ${name}`);
  } else {
    console.error(`STALE ${name}`);
    stale += 1;
  }
}
if (stale > 0) process.exitCode = 1;
