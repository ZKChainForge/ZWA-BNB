# Group A: trading interfaces

Normative. Status: **freeze candidate**, with the corrections of M00-R2. See
[Shared interfaces](M00-SHARED-INTERFACES.md) for conventions. No factory,
registry, verifier or adapter contract exists yet. The contracts under
`contracts/test/conformance/reference/` are test models, not candidates for deployment.

## 1. Order V1

Code: `shared/src/order.ts`, `shared/solidity/OrderV1.sol`.
Vectors: `order-v1.json`. **Unchanged since the audit, byte for byte.**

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

**Settlement currency** is `tokenIn` on BUY and `tokenOut` on SELL. For the
supported pairs it is USDT, so ZWA never collects a tokenized security as a fee.

**Expiry.** An order is executable while `now <= expiry` and refundable when
`now > expiry`. The two windows never overlap.

**Nonce.** Unique per (chain, factory). Resubmitting an identical order returns
the existing one. The same nonce with any other term is an error. The service
needs a unique database index. The in-memory `NonceRegistry` is a reference.

## 2. Order address

Code: `shared/src/create2.ts`, `shared/solidity/OrderAddressV1.sol`.
Vectors: `create2-v1.json`. Unchanged since the audit.

```
address = last 20 bytes of keccak256(0xff ++ order.factory ++ orderCommitment ++ initCodeHash)
```

1. The salt is the order commitment, unmodified.
2. `initCodeHash` is `keccak256` of the exact creation code passed to CREATE2.
   Zero and the hash of empty bytes are rejected.
3. The order contract should take no constructor arguments, so that
   `initCodeHash` is one constant per release. The factory passes the order in an
   initialization call within the same transaction.
4. Vikram publishes the production `initCodeHash` in V03. **None exists yet.** The
   vectors use a 22-byte probe (`probeInitCode`) that must never be deployed as an
   order contract.
5. Any change to compiler version, EVM version, optimizer or metadata settings
   changes the hash and moves every address.
6. No customer may be shown a funding address before the service has confirmed
   that its `initCodeHash` equals the deployed factory's.

## 3. Issue, execute, refund

Code: `shared/src/order-policy.ts`, `shared/solidity/OrderPolicyV1.sol`.
Vectors: `order-policy-v1.json`. These are three separate checks. None of them
changes the encoding.

**Passing the issue rules does not allow anyone to ask for money.** They are the
order-local part of the [funding gate](#11-funding-gate), which is the one complete
rule for that.

| | Issue | Execute | Refund |
|---|---|---|---|
| Who | Client and service at creation, and the funding gate | Factory | Factory |
| Structure, chain, factory | Yes | Yes | Yes |
| Clock | `now + 30 min <= expiry <= now + 24 h` | `now <= expiry` | `now > expiry`, or already executed |
| Fee ceiling | BUY fee fits. SELL ceiling covers the fee at `minOutput`. | Fee rules, section 6 | No |
| SELL refund address | `refundTo` equals `recipient` | No | No |
| Token list, cap, pause | Funding gate | Yes | **Never** |
| Policy, credential root, proof, verifier | Funding gate | Yes | **Never** |
| Trading adapter | No | Yes | **Never** |
| Executed before | No | Must be false | Read only to open the path early |

- **Refund is unconditional.** `requireRefundable` takes only the order, the
  chain, the factory, the clock and the factory's execution record. There is no
  parameter through which anything else could block it. Do not add one.
- **An unissuable order is still refundable.** Anyone can send tokens to an
  address the service never approved. Such an order fails issuance but refunds
  after its expiry. An order with an absurdly distant expiry is therefore a loss
  only for someone who bypassed both the service and the client check.
- **The destination is fixed.** A refund always goes to `order.refundTo`. There is
  no caller choice and no operator override.
- **SELL refunds return a restricted token.** The proof covers `recipient`, so
  issuance requires `refundTo == recipient`. The token can only return to an
  address that was approved before the deposit.
- **ZWA does not bypass the asset issuer.** If the token refuses a transfer to
  `refundTo`, the refund reverts and the balance waits at the order address until
  the issuer allows it. This is a known limit, not a defect to work around.

## 4. Factory

Code: `shared/solidity/IOrderFactoryV1.sol`. Implemented by Vikram, V03 to V05.

1. **Immutable.** No proxy, no upgrade, no self-destruct and no pause for refunds.
   Funds may sit at an undeployed address that only this code at this address can
   reach.
2. **Permanent execution record.** `executedAt[commitment]` is set in the
   factory's own storage before any external call and is never cleared. Code at the
   order address is not evidence: a contract that self-destructs in its creation
   transaction can be deployed again at the same address.
3. `refund` must work for an address that was funded but never deployed.
4. A failed execution leaves the input in place.
5. Anyone may call `execute` and `refund`. The proof and the committed terms
   authorize the movement, not the caller.

## 5. Eligibility proof

### Public inputs

Code: `shared/src/proof-inputs.ts`, `shared/solidity/EligibilityInputsV1.sol`,
`circuits/interface/order_public_inputs_v1.circom`.
Vectors: `proof-inputs-v1.json`. Unchanged since the audit.

| Index | Signal | Range | Where the adapter gets it |
|---|---|---|---|
| 0 | `credentialRoot` | 1 to r-1 | **Supplied by the prover.** Accepted only if the root registry accepts it now. |
| 1 | `policyRoot` | 1 to r-1 | Derived: `order.policyRoot` |
| 2 | `orderCommitmentHi` | 0 to 2^128-1 | Derived: `uint256(commitment) >> 128` |
| 3 | `orderCommitmentLo` | 0 to 2^128-1 | Derived: `uint256(commitment) mod 2^128` |
| 4 | `recipient` | 1 to 2^160-1 | Derived: `uint160(order.recipient)` |
| 5 | `orderExpiry` | 1 to 2^64-1 | Derived: `order.expiry` |

The caller passes three things: the order, `credentialRoot` and the proof. The order
does not contain a credential root, so input 0 cannot be derived from it. The adapter
takes input 0 from the caller and checks it against the root registry. It derives
inputs 1 to 5 from the immutable order and never accepts any of those five from the
caller. It also checks `policyRoot` together with `policyVersion` in the registry.

Five logical inputs use six scalars. A Keccak digest often exceeds the BN254
field, so it is split. Reducing it modulo r would let different digests share one
representation. `policyVersion` is bound through the commitment and checked with
`policyRoot` in the registry.

The circuit in `circuits/interface/` constrains every range above, including the
nonzero ones. **It is a range check for the interface. It does not verify investor
eligibility and proves nothing about an investor.** [The M01
statement](M01-ELIGIBILITY-STATEMENT.md) defines what the real circuit must prove.

### Verifier adapter

Code: `shared/solidity/IEligibilityVerifierV1.sol`. **Interface only.** Mahesh
delivers the verifier for V06.

- `proof` is `abi.encode(uint256[2] a, uint256[2][2] b, uint256[2] c)`, 256 bytes,
  with G2 coordinates in the order the pairing precompile expects.
- Public inputs as in the table above: `credentialRoot` from the prover and checked
  in the registry, the other five derived from the order.
- Success returns the function's own selector. Callers must compare it.

| Required rejection | How | Error |
|---|---|---|
| Invalid proof | Pairing check | `InvalidProof`, `MalformedProof` |
| Unrecognized credential root | Registry returns 0 | `UnrecognizedCredentialRoot` |
| Revoked credential | Every root that contains it is retired | `CredentialRootRetired` or `UnrecognizedCredentialRoot` |
| Unauthorized policy root | Registry pair check | `UnauthorizedPolicy` |
| Expired order | `block.timestamp > expiry` | `OrderExpired` |
| Recipient substitution | Input 4 and the commitment both change | `InvalidProof` |
| Reuse for another order | Inputs 2 and 3 change | `InvalidProof` |
| Wrong chain | `order.chainId` check | `WrongChain` |

Groth16 proofs are malleable. Never use a proof hash as a nullifier. The factory's
execution record prevents a second execution.

### Replacing a proof

Code: `shared/src/proof-submission.ts`.

A root rotation can invalidate the proof of a funded order. Its owner may submit a
new proof in `AWAITING_PAYMENT`, `PAYMENT_DETECTED`, `CONVERSION_PENDING` and
`FUNDED`. The commitment, recipient, policy root and expiry never change, so only
the credential root and the proof bytes can differ. Nothing is accepted after
expiry. The current proof stays in place until the verifier accepts the new one.

A buyer whose own credential was revoked cannot produce a new proof. They wait for
expiry and are refunded to `refundTo`. A **policy** rotation cannot be cured by a
new proof, because `policyRoot` is part of the order. Those orders are refunded.

## 6. Fees

Code: `shared/src/fees.ts`, `shared/solidity/ProtocolFeesV1.sol`.
Vectors: `fees-v1.json`, `fee-application-v1.json`.

`fee = floor(amount * bps / 10000)`

| Fee | Rate | Base | Rule |
|---|---|---|---|
| Trade, BUY | 20 bps | `exactInput` | Reverts if above `maxFee`. Issuance refuses such an order first. |
| Trade, SELL | 20 bps | Measured gross output | `actualFee = min(calculatedFee, maxFee)`. Reverts only if `gross - actualFee < minOutput`. |
| Loan | 50 bps | Principal | Deducted from the disbursement |

- **A better SELL price never fails an order.** Above the ceiling, the seller keeps
  the difference.
- **Loan example.** On 250 USDT the fee is 1.25 USDT. The borrower receives 248.75
  and owes 250 plus market interest. With a valid waiver they receive 250 and
  still owe 250 plus market interest. A waiver changes ZWA's fee and nothing else.
- **Known limit.** A seller chooses `minOutput` and `maxFee`. Issuance requires
  `maxFee` to cover the fee at `minOutput`, but a seller who sets `minOutput` far
  below the market lowers the ceiling and pays less than 0.20%. They carry the
  slippage risk in return. Closing this needs a price reference, which is V04's
  decision.
- **Treasury.** Fees go to one dedicated address, set at deployment. No address is
  written in this repository, and there is no default. The contract that pays fees
  calls `ProtocolFeesV1.requireTreasury` in its constructor and in any setter. It
  refuses zero, the factory and the settlement token. `npm run check:deployment`
  must pass before any deployment, and `assertLiveConfig` compares the configured
  treasury with the one the contracts use. A refund never reads the treasury.

## 7. Root registry

Code: `shared/solidity/IRootRegistryV1.sol` (read),
`shared/solidity/IRootRegistryAdminV1.sol` (change),
`shared/src/root-registry.ts`. Implemented by Vikram in V02. Any implementation
must pass `contracts/test/conformance/suites/RootRegistryConformance.sol`.

| Function | Who | Effect |
|---|---|---|
| `publishCredentialRoot` | Credential publisher | Rotation that only added credentials. Grace 0 by default, at most one hour. |
| `publishCredentialRootWithRevocation` | Credential publisher | Rotation that removed or changed a credential. Retires **every** earlier root in the same transaction. Has no grace parameter. |
| `retireCredentialRootsThrough` | Guardian or credential publisher | Emergency stop without a replacement |
| `publishPolicyRoot` | Policy publisher | Replaces the current policy at once |
| `retirePolicyRoot` | Guardian or policy publisher | Ends a policy without a replacement |

- Accept a root only if `acceptedUntil != 0 && block.timestamp <= acceptedUntil`.
  Grace never outlives the old root's own expiry.
- A root value is used once, ever. **A retired root cannot come back**, under any
  version. No function undoes a retirement.
- Versions rise by exactly one. Credential and policy roots have separate
  publishers. A guardian can retire and never publish.
- Every change emits an event: `CredentialRootPublished`, `CredentialRootsRetired`,
  `PolicyRootPublished`, `PolicyRootRetired`.
- **What the registry cannot see.** It holds roots, not leaves, so it cannot tell a
  removal from an addition. The publisher runs `assertAdditionsOnly` first and is
  trusted for the answer. If in doubt, use the revocation function. "Authenticated"
  below means signed by the credential publisher after that check.
- **Remaining window.** A revoked credential stays usable until the revocation
  transaction is on chain.

## 8. Funding request

Code: `shared/src/funding-request.ts`.

```
ZWAFundingRequestV1(bytes32 orderCommitment,address owner,uint8 fundingKind,bytes32 upstreamRefundHash)
```

`order.refundTo` cannot cover ZEC that 1Click returns before any token reaches
BNB Chain. This request binds the ZEC refund address, the route and the owner to
the commitment.

| Direction | Route | Upstream refund | BNB refund |
|---|---|---|---|
| BUY | 1 `ZEC_1CLICK` | `keccak256(zcashRefundAddress)` | `order.refundTo` |
| SELL | 2 `DIRECT_TOKEN` | Zero. A Zcash address is refused. | `order.refundTo` |

The service stores the digest once per commitment, in the same database
transaction as the order. The same digest returns the existing order. **Any other
digest for that commitment is a conflict (409)**, so a refund address cannot
change after the first request. The Zcash address is checked for syntax only.

**1Click quotes** use `EXACT_OUTPUT` with `amount = exactInput` and
`recipient = order address`. `EXACT_INPUT` delivers a variable amount, which would
not match the committed `exactInput`.

## 9. Who may call the API

Code: `shared/src/authorization.ts`, `ENDPOINT_AUTHORIZATION` in
`shared/src/api/schemas.ts`.

```
ZWAApiRequestV1(address caller,bytes32 audience,bytes32 action,bytes32 bodyHash,uint64 expiresAt,bytes32 nonce)
```

There are no accounts. The caller signs this struct as EIP-712 typed data with the
domain `EIP712Domain(string name,string version)`, name `ZWA API`, version `1`.
`audience` is the hash of the service origin, `action` of `METHOD path`, and
`bodyHash` of the exact body. A request lives at most 300 seconds and its nonce
works once.

| Principal | Key |
|---|---|
| Order owner | An access key the client creates for one order. It holds no funds and never appears on a chain, so it links nothing. |
| Borrower, lender | The BNB Chain wallet that holds the position |

A signature proves control of a key. The route must still compare the caller with
the recorded owner. Losing the order key loses access to the private view, not the
funds: execution and refund need no API access.

**What is private.** Only the owner may see application data. Chain data is public
whatever the API does.

| Private, owner only | Public on BNB Chain |
|---|---|
| Owner key, ZEC refund address, funding instruction, proof submissions, 1Click status, credit checks and consent | Order address, amounts, tokens, recipient, `refundTo`, execution, refund, loans, collateral |

The API never repeats the owner or the ZEC refund address, not even to the owner.

## 10. Order states

Code: `shared/src/order-state.ts`.

| State | Leaves to |
|---|---|
| `AWAITING_ELIGIBILITY` | `AWAITING_PAYMENT`, `REFUND_PENDING`, `EXPIRED` |
| `AWAITING_PAYMENT` | `PAYMENT_DETECTED`, `CONVERSION_PENDING`, `FUNDED`, `REFUND_PENDING`, `EXPIRED`, `FAILED` |
| `PAYMENT_DETECTED` | `CONVERSION_PENDING`, `FUNDED`, `REFUND_PENDING`, `FAILED` |
| `CONVERSION_PENDING` | `FUNDED`, `REFUND_PENDING`, `FAILED` |
| `FUNDED` | `EXECUTION_PENDING`, `REFUND_PENDING` |
| `EXECUTION_PENDING` | `COMPLETED`, `FUNDED` (reverted), `REFUND_PENDING` |
| `COMPLETED` | None. Surplus is refunded without reopening the order. |
| `EXPIRED` | `REFUND_PENDING` (late funds), `FAILED` |
| `REFUND_PENDING` | `REFUNDED`, `FAILED` |
| `REFUNDED` | `REFUND_PENDING` (late funds) |
| `FAILED` | `REFUND_PENDING` (late funds). Needs an operator. |

- `PROOF_REPLACED` keeps the state in the four states listed in section 5.
- `FUNDED` requires a finalized BNB Chain balance of at least `exactInput`. A
  1Click `SUCCESS` does not set it.
- `COMPLETED` requires a finalized settlement event and a checked change in the
  recipient's balance.
- `providerUpdate(state, status)` gives a defined answer for every state and every
  1Click status. A late payment on an expired order leads to a refund. A status
  that cannot belong to the order is reported and not applied.

## 11. Funding gate

Code: `shared/src/funding-gate.ts`, `shared/src/api/live-order.ts`.
Vectors: `funding-gate-v1.json`.

`authorizeFunding` is the **only** rule that allows ZWA to ask a customer for money.
It runs for every response, on fresh chain state, and it creates the payment
instruction itself. It needs all of these:

| # | Condition | Refused with |
|---|---|---|
| 1 | Valid canonical order | The order's own error |
| 2 | Supported network, and an RPC endpoint on that network | `UnsupportedNetwork`, `WrongChain` |
| 3 | Approved factory | `WrongFactory` |
| 4 | Chain state at most 60 seconds from now | `StaleObservation` |
| 5 | Approved init-code hash, equal to `factory.initCodeHash()` | `InvalidInitCodeHash`, `InitCodeHashMismatch` |
| 6 | CREATE2 destination recomputed here, equal to `factory.orderAddress(order)` | `DestinationMismatch` |
| 7 | Exactly one approved market for this direction and token pair, and it is open | `UnsupportedMarket`, `MarketNotOpen` |
| 8 | `exactInput` within the cap of that market | `OrderCapExceeded` |
| 9 | Protocol not paused | `ProtocolPaused` |
| 10 | Not executed, and in state `AWAITING_PAYMENT` | `AlreadyExecuted`, `OrderNotAwaitingPayment` |
| 11 | The issue rules of section 3: lifetime, fee ceiling, SELL refund address | `ExpiryTooSoon`, `ExpiryTooFar`, `FeeExceedsMax`, `MaxFeeTooLow`, `SellRefundNotRecipient` |
| 12 | (`policyRoot`, `policyVersion`) authorized now | `UnauthorizedPolicy` |
| 13 | No replacement proof required | `ReplacementProofRequired` |
| 14 | The approved verifier accepts the current proof of this order now | `WrongVerifier`, `EligibilityUnavailable`, `EligibilityNotVerified` |
| 15 | The credential root of that proof is accepted now | `CredentialRootNotAccepted` |
| 16 | Route, owner and ZEC refund address equal the stored funding request | `FundingRequestConflict`, `WrongFundingRoute` |
| 17 | BUY: the quote pays exactly `exactInput` of `tokenIn` to the recomputed address and returns ZEC to the stored address | `QuoteRequired`, `QuoteMismatch` |
| 18 | BUY: the quote is open for at least 10 minutes, and ends at least 20 minutes before the order expires | `QuoteExpiresTooSoon`, `QuoteOutlivesOrder` |

- **It fails closed.** A value that is missing, unreadable or old refuses.
- **The API cannot go around it.** `liveOrderResponse` is the only way to build a
  LIVE order response. It accepts an authorization that this module made, for the
  same order, once, within 60 seconds. A copy, an old one or an invented one is
  refused with `FundingNotAuthorized`.
- **An address is an instruction too.** Anyone can pay an order address, so an
  unfunded order shows it only together with an authorized instruction.
- **Nobody is asked twice.** Once a deposit is seen, the instruction is gone.
- **The minimum lifetime counts from the gate.** An order created with exactly 30
  minutes cannot be funded once any time has passed. Clients propose two hours,
  which leaves 90 minutes to prove and pay.
- **The cap** is measured on `exactInput`, in units of `tokenIn`, separately for each
  direction. A SELL cap on `minOutput` would be the seller's own choice.
- **Known limit.** A customer cannot check that a 1Click deposit address belongs to
  the quote. For a ZEC-funded BUY the service is trusted for that address.

### New funding and recovery are different questions

| | New funding | Recovery of money already sent |
|---|---|---|
| Rule | `authorizeFunding` | `assertRefundable`, `requireRefundable` |
| Reads | Everything in the table above | The order, the chain, the factory, the clock and the execution record |
| Pause, retired root, lost verifier, closed market | Refuses | **No effect** |
| Destination | Order address, or the 1Click deposit address | `order.refundTo`. ZEC that 1Click returns goes to the stored ZEC address. |
| API | `canFund` and `funding` | `refund` and the order address, without an authorization |

A gate that closes after a customer paid takes nothing away. The order executes if
the factory still allows it, and is refundable after its expiry if not.

## 12. Approved parameters

Approved by Mahesh for M00-R2. A test or vector pins every number.

| Parameter | Value |
|---|---|
| Shortest order lifetime | 30 minutes |
| Default order lifetime | 2 hours, **subject to the measured time of the real route** |
| Longest order lifetime | 24 hours |
| SELL refund destination | The committed, authorized `recipient` |
| Trading fee | 20 basis points |
| Lending fee | 50 basis points |
| Treasury | Dedicated and configurable. **Not named yet. No deployment without it.** |
| Root grace | Zero by default. At most one hour, for an authenticated additions-only rotation. |

| Root role | May | May not |
|---|---|---|
| Credential publisher | Publish credential roots, and revoke | Publish policies |
| Policy publisher | Publish and retire policy roots | Publish credential roots |
| Emergency guardian | Pause new funding and execution. Retire credential and policy roots. | Publish any root, or grant any credential authorization |

- A revocation retires every affected root in the same transaction. Those are all
  earlier credential roots, because each still proves the revoked credential.
- A retired root never returns.
- A pause by the guardian stops funding and execution. It never stops a refund.
- **Not decided: who may end a pause.** The approval gives the guardian the power to
  pause and does not mention resuming. V02 and V03 need the answer. Until then,
  assume that the guardian cannot resume.

**Required of V04.** Measure the execution cost on the actual supported route, on a
fork and then on the real network, before anyone fixes an execution gas budget. This
document sets none. The measurement also decides whether the default lifetime and the
split of 10 and 20 minutes in condition 18 are workable.
