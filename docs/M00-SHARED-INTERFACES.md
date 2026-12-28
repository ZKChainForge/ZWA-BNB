# M00 shared interfaces

This document is normative. If code disagrees with it, stop and ask Mahesh.
The vectors in `shared/vectors/` are the executable form of the same rules.

Status: **proposed**. The V1 encodings freeze when Mahesh approves M00 and
Vikram and Akshay agree.

## 1. Conventions

| Topic | Rule |
|---|---|
| Hash | Keccak-256 of `abi.encode(TYPEHASH, fields...)`. Every field is static, so each occupies one 32-byte word. |
| Type hash | `keccak256` of the EIP-712 type string. Each digest equals EIP-712 `hashStruct`. No EIP-712 domain or signature prefix is applied. |
| Integers in JSON | Canonical decimal strings: no sign, leading zero, exponent, whitespace or JSON number |
| Addresses in JSON | Lowercase hex. Mixed case is accepted only with a valid EIP-55 checksum and is normalized to lowercase. The zero address is invalid. |
| Amounts | Atomic units of the named token, at most `2^128 - 1` |
| Time | Unix seconds, `uint64` |
| Unknown or missing keys | Rejected |

Token decimals are never assumed. **USDT on BNB Smart Chain has 18 decimals,
not 6.** This was read from the contract on chain 56.

## 2. Order V1

Code: `shared/src/order.ts`, `shared/solidity/OrderV1.sol`.
Vectors: `order-v1.json`.

```
ZWAOrderV1(uint256 chainId,address factory,uint8 direction,address tokenIn,address tokenOut,uint256 exactInput,uint256 minOutput,uint256 maxFee,address recipient,address refundTo,uint64 expiry,bytes32 nonce,uint256 policyRoot,uint64 policyVersion)
```

Type hash: `0x27df221852e9fabc3b8ab6ef3fa8754fcc69dd619627afd3ba1e0c33915e2cc1`

`orderCommitment = keccak256(abi.encode(TYPEHASH, order))`, a 480-byte preimage.

| # | Field | Type | Rule |
|---|---|---|---|
| 1 | `chainId` | uint256 | Nonzero. Must equal `block.chainid` at the factory. |
| 2 | `factory` | address | Nonzero. Must equal the executing factory. |
| 3 | `direction` | uint8 | 0 BUY, 1 SELL |
| 4 | `tokenIn` | address | Nonzero, different from `tokenOut` |
| 5 | `tokenOut` | address | Nonzero |
| 6 | `exactInput` | uint256 | 1 to 2^128-1, in `tokenIn`, including any BUY fee |
| 7 | `minOutput` | uint256 | 1 to 2^128-1, in `tokenOut`, net to the recipient |
| 8 | `maxFee` | uint256 | Fee ceiling in the settlement currency. Strictly below `exactInput` on BUY and `minOutput` on SELL. |
| 9 | `recipient` | address | Nonzero, and not the factory or either token |
| 10 | `refundTo` | address | Same rule. Receives `tokenIn` on BNB Chain. **It is not the ZEC refund address.** |
| 11 | `expiry` | uint64 | Nonzero |
| 12 | `nonce` | bytes32 | Nonzero and random |
| 13 | `policyRoot` | uint256 | 1 to r-1, where r is the BN254 scalar field order |
| 14 | `policyVersion` | uint64 | Nonzero |

**Settlement currency** is `tokenIn` on BUY and `tokenOut` on SELL, so ZWA never
collects a tokenized security as a fee.

**Expiry.** An order is executable while `now <= expiry` and refundable when
`now > expiry`. The two windows never overlap.

**Nonce.** Unique per (chain, factory). Resubmitting an identical order returns
the existing one. The same nonce with any other term is an error. The service
needs a unique database index; the in-memory `NonceRegistry` is a reference.

**Validation split.** `validate` checks structure only. The factory must also
check its domain (`requireDomain`), the clock, the approved-token list, the
policy approval, any cap, and that the order was not executed already.

## 3. Order address

Code: `shared/src/create2.ts`, `shared/solidity/OrderAddressV1.sol`.
Vectors: `create2-v1.json`.

```
address = last 20 bytes of keccak256(0xff ++ order.factory ++ orderCommitment ++ initCodeHash)
```

1. The salt is the order commitment, unmodified.
2. `initCodeHash` is `keccak256` of the exact creation code passed to CREATE2.
   Zero and the hash of empty bytes are rejected.
3. The order contract should take no constructor arguments, so that
   `initCodeHash` is one constant per release. The factory passes the order in
   an initialization call within the same transaction.
4. Vikram publishes the production `initCodeHash` in V03. **None exists yet.**
   The vectors use a 13-byte probe (`probeInitCode`) that must never be deployed
   as an order contract.
5. Any change to compiler version, EVM version, optimizer or metadata settings
   changes the hash and moves every address.
6. No customer may be shown a funding address before the service has confirmed
   that its `initCodeHash` equals the deployed factory's.

## 4. Eligibility proof inputs

Code: `shared/src/proof-inputs.ts`, `shared/solidity/EligibilityInputsV1.sol`,
`circuits/interface/order_public_inputs_v1.circom`.
Vectors: `proof-inputs-v1.json`.

| Index | Signal | Range | Source |
|---|---|---|---|
| 0 | `credentialRoot` | 1 to r-1 | Chosen by the prover, checked against the registry |
| 1 | `policyRoot` | 1 to r-1 | `order.policyRoot` |
| 2 | `orderCommitmentHi` | 0 to 2^128-1 | `uint256(commitment) >> 128` |
| 3 | `orderCommitmentLo` | 0 to 2^128-1 | `uint256(commitment) mod 2^128` |
| 4 | `recipient` | 1 to 2^160-1 | `uint160(order.recipient)` |
| 5 | `orderExpiry` | 1 to 2^64-1 | `order.expiry` |

Five logical inputs use six scalars. A Keccak digest often exceeds the BN254
field, so it is split. Reducing it modulo r would let different digests share
one representation.

`policyVersion` is not a separate signal. It is bound through the commitment and
checked together with `policyRoot` in the registry.

M01 circuit obligations:

- Declare the public signals in exactly this order and keep these range checks.
- Constrain both commitment limbs. The circuit does not open the digest.
- Prove that `recipient` belongs to the holder's approved set and that the
  credential remains valid at `orderExpiry`.

## 5. Verifier adapter

Code: `shared/solidity/IEligibilityVerifierV1.sol`. **Interface only: no verifier
exists.** Mahesh delivers it for V06.

```solidity
function verifyEligibility(OrderV1 calldata order, uint256 credentialRoot, bytes calldata proof)
    external view returns (bytes4 magic);
function verificationKeyHash() external view returns (bytes32);
```

- `proof` is `abi.encode(uint256[2] a, uint256[2][2] b, uint256[2] c)`, 256 bytes,
  with G2 coordinates in the order the pairing precompile expects.
- The adapter rebuilds all six public inputs from the order. It never accepts
  them from the caller.
- Success returns the function's own selector. Callers must compare it. Checking
  only that the call did not revert would accept a contract whose fallback
  silently succeeds.

| Required rejection | How | Error |
|---|---|---|
| Invalid proof | Pairing check | `InvalidProof`, `MalformedProof` |
| Unrecognized credential root | Registry returns 0 | `UnrecognizedCredentialRoot` |
| Revoked credential | New root omits it, and the old root gets no grace | `CredentialRootRetired` or `UnrecognizedCredentialRoot` |
| Unauthorized policy root | Registry pair check | `UnauthorizedPolicy` |
| Expired order | `block.timestamp > expiry` | `OrderExpired` |
| Recipient substitution | Input 4 and the commitment both change | `InvalidProof` |
| Reuse for another order | Inputs 2 and 3 change | `InvalidProof` |
| Wrong chain | `order.chainId` check | `WrongChain` |

Groth16 proofs are malleable: one valid proof can be turned into another valid
proof of the same statement. Never use a proof hash as a nullifier. Prevent a
second execution with per-order state.

## 6. Root registry

Code: `shared/solidity/IRootRegistryV1.sol`. Implemented by Vikram in V02.

- `credentialRootAcceptedUntil(root)` returns 0 for a root that was never
  approved or was cut off, `type(uint64).max` for the current root, and
  otherwise the last second of its grace window.
- `isPolicyAuthorized(root, version)` is true only for the approved pair.
- **A rotation that removes any credential must give all earlier roots zero
  grace.** Rotations that only add credentials may allow a window.

## 7. Fees

Code: `shared/src/fees.ts`, `shared/solidity/ProtocolFeesV1.sol`.
Vectors: `fees-v1.json`.

`fee = floor(amount * bps / 10000)`

| Fee | Rate | Base | Paid in |
|---|---|---|---|
| Trade, BUY | 20 bps | `exactInput` | `tokenIn` |
| Trade, SELL | 20 bps | Gross swap output | `tokenOut` |
| Loan | 50 bps | Principal | Loan token |

A trade reverts if the fee exceeds `maxFee`. A SELL also reverts if the output
net of the fee is below `minOutput`. A 250 USDT loan carries a 1.25 USDT fee, or
0 with a valid waiver. Rates and the fee recipient await ratification.

## 8. Repayment records

Code: `shared/src/credit/record.ts`, `shared/solidity/RepaymentRecordV1.sol`.
Vectors: `credit-v1.json`.

`LoanOutcomeV1` is what the lending contract knows when a loan closes:
`sourceChainId, sourceContract, loanId, borrowerCommitment, principalToken,
principal, outcome, dueAt, closedAt, sequence`.

| `outcome` | Value | Rule |
|---|---|---|
| ON_TIME | 1 | `dueAt != 0` and `closedAt <= dueAt` |
| LATE | 2 | `dueAt != 0` and `closedAt > dueAt` |
| DEFAULT | 3 | |
| LIQUIDATED | 4 | |

Zero is invalid, so uninitialized storage can never read as ON_TIME. Partial
repayment is not a terminal outcome and produces no record.

`RepaymentRecordV1` adds the finalized event: `blockNumber, blockHash,
transactionHash, logIndex, recordVersion, policyVersion`.

**Completeness.** Per borrower, the lending contract stores a count and a head:

```
head[0] = 0
head[n] = keccak256(abi.encode(HEAD_TYPEHASH, head[n-1], outcomeDigest[n]))
```

`RepaymentSnapshotV1` covers a borrower's whole history and is signed by an
authorized issuer: secp256k1 over the raw digest, 65 bytes, low `s`, `v` 27 or 28.

A consumer must reject a snapshot unless all of these hold:

| Threat | Check |
|---|---|
| Unauthorized issuer | Recovered signer is on the approved list |
| Omitted loan | Count and head equal `loanHistory()` read from the source contract |
| Fabricated or altered loan | Recomputed head equals the source contract's head |
| Duplicate loan or event | Unique `loanId` and unique (transaction, log index) |
| Gap or reordering | `sequence` is 1, 2, 3 ... with non-decreasing blocks |
| Unfinalized event | `blockNumber <= finalizedBlockNumber` |
| Old snapshot | `snapshotVersion` exceeds the last accepted version |
| Wrong context | Consumer, source, borrower, token and policy version all match |

An issuer signature alone is never enough. The head comparison is what stops an
authorized issuer from hiding or inventing a loan. If the source cannot be read,
the check fails closed.

## 9. Credit policy and eligibility

Policy version 1, for demonstration only:

- A loan qualifies if its original principal is at least 100 USDT, using the
  approved token's configured decimals.
- At least 3 qualifying terminal loans, else `INSUFFICIENT_HISTORY`.
- Eligible if `5 * onTimeLoans >= 4 * totalLoans`.
- At most 1,000,000 counted loans, which keeps the products within 32 bits.
- LATE, DEFAULT and LIQUIDATED all count in the total and not as on time.

| On time / total | Result |
|---|---|
| 2/2 | Insufficient history |
| 3/3 | Eligible |
| 3/4 | Ineligible |
| 4/5 | Eligible |
| 79/100 | Ineligible |
| 80/100 | Eligible |

`tests/reference/credit-oracle.ts` is the plaintext oracle for these cases.
**This is NOT an FHE implementation.**

`EligibilityResultV1` binds `borrowerCommitment, offerId, loanTermsHash,
sourceChainId, sourceContract, sourceRecordVersion, sourceHistoryHead,
policyVersion, destinationChainId, destinationVerifier, nonce, expiry, eligible`.

`loanTermsHash` covers the lender, offer, market, borrower address, collateral,
principal, fee rate, due date and offer expiry.

`ICreditEligibilityVerifierV1.verifyResult` establishes **authenticity only** and
returns its selector. The lending contract must then check every bound field, that
`sourceHistoryHead` equals the head it stores now, that `eligible` is true, that
the result has not expired and that the nonce is unused. It then consumes the
nonce.

**Waivers fail closed, and lending stays open.**

- Missing, invalid, expired, reused, stale or unavailable results never waive a fee.
- The lending contract wraps the verifier call in `try/catch` with a gas cap, so
  a broken verifier cannot block a loan.
- With `requireWaiver = false` the borrower pays the standard fee. With `true`
  the transaction reverts, so nobody is charged a fee they did not expect.
- A waiver changes only ZWA's fee. It never changes collateral, interest or
  liquidation terms.

| Type | Type hash |
|---|---|
| Loan outcome | `0xefee27c20aaf3283d665fc86cfb92865511c11674d535da4c775b992d775a8a0` |
| History head | `0xfde49e9e5fc3ecf753443f0551b497d76e9671d37cfc2522aa9b100a30b595a4` |
| Repayment record | `0xf0d520fe4dcdb219db92fb5dc9414a6195cd5f1d23152f9108459b1729ec22a2` |
| Repayment snapshot | `0xc64c458058fb0798c7a87ace80cc20d1173872c747d3c0c11f7028f8e55f594d` |
| Loan terms | `0xe1fe1e1c9471d9500967ced93bf6061c7acc5d9f61973c962ae54eb9e5636861` |
| Eligibility result | `0x4ad3bf409dc94372fe162e0e2e0ca6dfe4e08f07f38006ee3182fe1983639d80` |

## 10. HTTP API

Code: `shared/src/api/schemas.ts`. The `ENDPOINTS` table lists the request and
response schema for each route.

| Method and path | Purpose |
|---|---|
| `GET /markets` | Markets and availability |
| `POST /orders` | Create an order. Identical resubmission is idempotent. |
| `GET /orders/:id` | Order state |
| `POST /orders/:id/proof` | Submit an eligibility proof |
| `POST /credentials` | Issue a demo credential |
| `GET /credentials/leaves` | The complete leaf list, never a single path |
| `POST /loans/quote` | Loan quote |
| `POST /loans` | Borrow |
| `POST /loans/:id/repay` | Partial or full repayment |
| `POST /loans/:id/release` | Release collateral |
| `POST /lender/supply` | Lender supply |
| `POST /lender/withdraw` | Lender withdrawal |
| `POST /credit/consent` | Opt in to or out of the private credit check |
| `GET /credit/eligibility/:id` | Status of the check |

The server requests a leaf list, not a path, because asking for one path would
reveal which credential is in use. Lending routes return unsigned calls for the
user's own wallet. The service never holds a user key.

Every body carries `mode`, `canFund` and `canExecute`. In `FIXTURE` mode the
schema forces both flags to `false`, requires the notice text, and requires
`predictedOrderAddress`, `funding`, `execution`, `refund` and `receipt` to be
null. A fixture that names a transaction does not validate.

## 11. Order states

Code: `shared/src/order-state.ts`.

| State | Leaves to |
|---|---|
| `AWAITING_ELIGIBILITY` | `AWAITING_PAYMENT`, `EXPIRED` |
| `AWAITING_PAYMENT` | `PAYMENT_DETECTED`, `CONVERSION_PENDING`, `FUNDED`, `REFUND_PENDING`, `EXPIRED`, `FAILED` |
| `PAYMENT_DETECTED` | `CONVERSION_PENDING`, `FUNDED`, `REFUND_PENDING`, `FAILED` |
| `CONVERSION_PENDING` | `FUNDED`, `REFUND_PENDING`, `FAILED` |
| `FUNDED` | `EXECUTION_PENDING`, `REFUND_PENDING` |
| `EXECUTION_PENDING` | `COMPLETED`, `FUNDED` (reverted), `REFUND_PENDING` |
| `COMPLETED` | None. Surplus is refunded without reopening the order. |
| `EXPIRED` | `REFUND_PENDING` (late funds) |
| `REFUND_PENDING` | `REFUNDED`, `FAILED` |
| `REFUNDED` | `REFUND_PENDING` (late funds) |
| `FAILED` | `REFUND_PENDING` (late funds). Needs an operator. |

- `FUNDED` requires a finalized BNB Chain balance of at least `exactInput`. A
  1Click `SUCCESS` does not set it.
- `COMPLETED` requires a finalized settlement event and a checked change in the
  recipient's balance.
- Polling can skip 1Click statuses. Apply an event only when the status changes.

**1Click quotes** use `EXACT_OUTPUT` with `amount = exactInput` and
`recipient = order address`. `EXACT_INPUT` delivers a variable amount, which
would not match the committed `exactInput`.

## 12. Changing an interface

1. Propose the change to Mahesh with the reason.
2. All three owners agree.
3. Give it a new type name (`...V2`), new vectors and new conformance tests.
4. Keep V1 unchanged for as long as any V1 order can hold funds.
