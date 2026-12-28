# Group B: credit interfaces

Normative for tests, and **provisional**. V01 (real market behaviour) and A01
(real Zama runtime) may both change it. Do not deploy anything that depends on it.
**Every live fee waiver is disabled** until [section 10](#10-before-any-live-waiver)
is met. See [Shared interfaces](M00-SHARED-INTERFACES.md) for conventions.

Version 2 replaces version 1, which was withdrawn before use. Version 1 could not
represent a repaid loan without a deadline, had no opening time, and said nothing
about the encrypted values that the credit check computes on.

## 1. What is trusted

**A plaintext history commitment does not authenticate encrypted values.** The
history head shows that the public records are complete and genuine. It says nothing
about ciphertexts. A Zama input proof shows that somebody knew the plaintext, not
that the plaintext is true.

The link is a signature by an **authorized credit issuer** over the exact
encrypted-input identifiers. That issuer is trusted for one thing nobody else can
check: that ciphertext *i* encrypts the score class of public record *i*.

| Issuer can | Issuer cannot |
|---|---|
| Attest false ciphertexts for a real history, in either direction | Hide, invent, reorder or alter a loan. Count and head must equal the source contract's. |
| Refuse to attest | Block a loan. The borrower pays the standard fee. |
| See everything it encrypts, which is derived from public records | Move funds or change loan terms |

**If an issuer key is compromised**, false waivers are possible and the consumer
contract cannot detect them. The loss is limited to ZWA's own fee on each affected
loan. Anyone who has the public records can recompute the score and compare it with
the revealed eligibility bit, so audit a sample. Remove the issuer: new
submissions fail at once. Then publish a new policy version, which voids results
already issued.

**What stays public.** The lending contract emits each outcome in clear under the
borrower commitment, and enrollment links accounts to it publicly. FHE hides the
issuer's encoded inputs and the count during computation. It does not hide the
repayment history, because the source events are public. **Do not describe this as
a private repayment history.** Private inputs would need outcomes that are not
public events, which is a different design.

## 2. Loan terms

Code: `shared/src/credit/loan.ts`, `shared/solidity/LoanV2.sol`.

`LoanTermsV2` is fixed before the loan opens. The lending contract stores its hash
and opening time, and neither can change.

| `deadlineKind` | Value | `dueAt` | Meaning |
|---|---|---|---|
| NONE | 0 | 0 | Flexible loan. There is nothing to be late for. |
| ZWA_POLICY | 1 | After `offerExpiry` | A target that ZWA sets and the borrower accepts before opening. **The market does not enforce it.** |
| MARKET_MATURITY | 2 | After `offerExpiry` | A maturity the underlying market enforces itself |

A user interface must say which kind applies. Never call a ZWA target a market
maturity. V01 decides whether kind 2 exists at all on the chosen market.

`principal` is the debt at opening. ZWA's fee comes out of the disbursement and
never off the debt.

## 3. Outcomes

| `outcome` | Value | Rule |
|---|---|---|
| ON_TIME | 1 | `dueAt != 0` and `closedAt <= dueAt` |
| LATE | 2 | `dueAt != 0` and `closedAt > dueAt` |
| DEFAULT | 3 | Any deadline kind. Needs `evidenceHash`. |
| LIQUIDATED | 4 | Any deadline kind. Needs `evidenceHash`. |
| REPAID_NO_DEADLINE | 5 | `dueAt == 0` |

- Zero is invalid, so uninitialized storage can never read as a good outcome.
- A repayment has exactly one correct outcome. The contract does not choose it.
- `openedAt` is required. `closedAt >= openedAt`, and a deadline is after opening.
- Partial repayment is not terminal and produces no record.
- **Every terminal loan of an enrolled borrower is recorded**, whatever its
  outcome, asset or size, in the transaction that closes it. Nothing is skipped
  because it is bad.
- Terms that pass validation can always be closed. A repayment can never revert
  because its outcome has no representation.

TypeScript and Solidity accept exactly the same outcomes. A matrix of 900
combinations in `credit-v2.json` checks this in both.

## 4. Borrowers

Code: `shared/solidity/ICreditSourcesV2.sol`. Suites:
`BorrowerRegistryConformance.sol`, `LoanOutcomeSourceConformance.sol`.

| Interface | Provides | Owner |
|---|---|---|
| `IBorrowerRegistryV2` | Account to commitment | Akshay, A02 |
| `ILoanOutcomeSourceV2` | Count and head per borrower, opened loans, latest record | Vikram, V09 |
| `ICreditSnapshotSourceV2` | Last accepted snapshot version and attestation digest | Akshay, A06 |

- An account maps to one commitment for ever. A commitment is never deleted,
  reused or emptied, so enrolling again does not erase a history.
- Enrolling or linking needs the authority **and** a signature by the account
  (`ZWABorrowerConsentV2`). Nobody can attach their bad loans to someone else.
- All accounts of a borrower share one history.
- The lending contract reads the commitment from the registry when a loan opens.
  The caller never supplies it.
- Suspension stops waivers. Loans are still recorded.
- An account that is not enrolled can borrow at the standard fee. Its loans are not
  recorded, and loans opened before enrollment never enter the history.

Open for A02: how the commitment is derived, and consent from contract wallets,
which cannot produce the signature required here.

## 5. History and corrections

```
head[0] = 0
head[n] = keccak256(abi.encode(HEAD_TYPEHASH, head[n-1], outcomeDigest[n]))
```

The lending contract stores `count` and `head` per borrower.

**A correction appends.** It is a new record with the next `sequence`,
`recordVersion + 1`, and `supersedes` set to the digest it replaces. Only
`outcome`, `closedAt` and `evidenceHash` may differ. Only the correction authority
may make one. The old record stays in the history and no longer counts.

**A chain reorganization** changes the head that the source contract stores. An
attestation made on the abandoned branch then fails the head comparison. Issuers
attest finalized blocks only, and the consumer compares the claimed block with its
own view of finality.

**Trusted, not proven.** Block hash, transaction hash, log index and issue time are
the issuer's word. The consumer checks the outcomes themselves, the count, the head
and that the finalized block number is not in the future.

## 6. Issuer attestation

Code: `shared/src/credit/snapshot.ts`, `shared/solidity/CreditSnapshotV2.sol`.

`RepaymentSnapshotV2` binds the consumer chain and contract, source chain and
contract, borrower commitment, snapshot version, policy version, record count,
history head, records digest, finalized block, issuer, encryption domain, number
and digest of the encrypted inputs, issue time and expiry. The issuer signs its
digest directly. It is valid for at most 24 hours.

A consumer checks in this order and stops at the first failure:

| Step | Check | Errors |
|---|---|---|
| 1 | The recovered signer is the named issuer, and is authorized | `InvalidSignature`, `WrongIssuer`, `UnauthorizedIssuer` |
| 2 | Source is approved, borrower matches, time window is open, block is final, count and head equal the source contract's | `UnapprovedSource`, `WrongBorrower`, `AttestationNotYetValid`, `AttestationExpired`, `UnfinalizedSnapshot`, `IncompleteHistory`, `HistoryHeadMismatch` |
| 3 | Consumer, encryption domain and policy match, and the version is newer than the last accepted one | `WrongConsumer`, `WrongEncryptionDomain`, `WrongPolicyVersion`, `ReplayedAttestation`, `StaleSnapshot` |
| 4 | The submitted identifiers are the signed ones, in order, one per record | `EncryptedInputMismatch` |
| 5 | The FHE runtime accepts the input proof for exactly those identifiers | `EncryptedInputInvalid`, `EncryptedInputUnavailable` |
| 6 | Eligibility is computed over them | |

A source that cannot be read, or a runtime that does not answer, rejects.

### Encrypted inputs: provisional

`ZWAEncryptionDomainV2Provisional` binds a scheme label, host chain, consumer
contract, input submitter, network or key context, and input layout. **A01 has not
run the Zama runtime, so "Provisional" is part of the type name.** Identifiers are
opaque `bytes32` values. Nothing here builds or parses a ciphertext.

Facts read from the published source of `@fhevm/solidity` 0.14.9 and
`@fhevm/host-contracts` 0.9.0. We have not exercised them. A01 must confirm each:

- An external handle is a `bytes32` derived from the ciphertext.
- An input proof binds handles to a user address, a contract and a chain. The user
  is the direct caller of the consumer.
- One proof covers at most 255 handles, so a longer history needs several.
- **An empty input proof takes another path** that only checks access rights. The
  consumer must reject an empty proof.

Input layout: one encrypted 8-bit score class per record, in sequence order,
superseded and excluded records included.

## 7. Credit policy

Policy version 2, **for demonstration only. It is not an underwriting model.** The
thresholds are the ones agreed for version 1.

- At least 3 counted loans, else `INSUFFICIENT_HISTORY`.
- Eligible if `5 * onTime >= 4 * total`, which is 80%.
- At most 1,000,000 records. **This is an arithmetic bound only.** It keeps the
  products within 32 bits. It is not a measured or supported FHE workload, and
  nobody has shown that a history anywhere near this size can be processed.

| Record | Counts as |
|---|---|
| Superseded by a correction | Excluded |
| Asset not on the approved list | Excluded |
| Principal below 100 whole tokens | Excluded |
| REPAID_NO_DEADLINE | Excluded from both counts |
| ON_TIME | On time |
| LATE, DEFAULT, LIQUIDATED | Adverse: in the total, not on time |

An excluded record stays in the history. An exclusion never depends on the outcome
being bad. If a record claims the wrong decimals for an approved token, its size is
unknown, so it can count against the borrower and never for them.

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

### Known weaknesses, not solved

| Weakness | Consequence |
|---|---|
| **Small-loan farming.** Three 100 USDT loans cost 1.50 USDT in fees. | Pays for itself on one waived loan above 300 USDT |
| **Self-lending.** A borrower can supply the liquidity they borrow. | A good record shows spent fees, not creditworthiness |
| **Unequal principals.** Each loan counts once. | A 1,000,000 USDT default and four good 100 USDT loans still give 80% |
| **Small defaults.** Loans below the minimum are excluded. | Any number of defaults just under 100 USDT have no effect |
| **Other assets.** They cannot be scored. | A default in an unsupported token has no effect |
| **Sybil enrollment.** One person may hold several commitments. | Depends entirely on the enrollment authority |
| **Unenforceable targets.** A ZWA_POLICY deadline has no market consequence. | LATE measures punctuality towards ZWA's target only |

### Proposed scoring changes, not adopted

These need a decision by Mahesh and a new policy version. None is implemented, and
M00-R2 did not change that.

1. Count an adverse outcome below the minimum principal, once it exceeds a dust
   limit.
2. Count an adverse outcome in an unsupported asset.
3. Require a minimum loan duration. `openedAt` now makes this possible.
4. Weight by principal, or require the largest loans to be good.
5. Cap the waived fee per borrower and period, so farming cannot pay.

## 8. Eligibility result and waiver

Code: `shared/src/credit/eligibility.ts`, `shared/solidity/CreditEligibilityV2.sol`.

`EligibilityResultV2` binds the borrower commitment, offer, loan terms, source,
snapshot version, **attestation digest**, history head, policy version, destination
chain and verifier, nonce, expiry and the eligibility bit.

The lending contract grants a waiver only if all of these hold:

- The verifier authenticated the result.
- The borrower commitment equals the registry's for `msg.sender`, and is active.
- The terms hash equals its own, on this chain.
- The snapshot version and attestation digest equal the latest that the credit
  contract accepted.
- The history head equals the one it stores **now**.
- Policy, destination, expiry and offer expiry are valid, and the nonce is unused.
- `eligible` is true.

### Calling the verifier

Code: `shared/solidity/CreditVerifierCallV2.sol`. **Do not use `try/catch`.** It
still reverts the caller when the target has no code, or returns data that does not
decode. Use `CreditVerifierCallV2.check`, a low-level `staticcall` that:

- pins the verifier's code hash when it is configured, and compares it on each call;
- limits the gas (30,000 to 5,000,000) and the attestation (16,384 bytes);
- copies at most 32 bytes back, whatever the verifier returns;
- accepts only exactly 32 bytes equal to the selector, padding included;
- does not call at all unless the gas for opening the loan stays in reserve.

It never reverts because of the verifier. Anything other than `AUTHENTIC` means the
standard fee.

**Waivers fail closed, and lending stays open.** With `requireWaiver = false` the
borrower pays the standard fee. With `true` the transaction reverts, so nobody is
charged a fee they did not expect. A waiver sets ZWA's fee to zero. It never
changes the debt, collateral, market interest or liquidation terms.

## 9. Type strings

```
ZWALoanTermsV2(uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,bytes32 borrowerCommitment,address collateralToken,uint256 collateralAmount,address loanToken,uint8 loanTokenDecimals,uint256 principal,uint16 protocolFeeBps,uint8 deadlineKind,uint64 dueAt,uint64 offerExpiry)
ZWALoanOutcomeV2(uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,bytes32 loanTermsHash,address principalToken,uint8 principalDecimals,uint256 principal,uint8 outcome,uint8 deadlineKind,uint64 openedAt,uint64 dueAt,uint64 closedAt,bytes32 evidenceHash,uint64 sequence,uint64 recordVersion,bytes32 supersedes)
ZWAHistoryHeadV2(bytes32 previousHead,bytes32 outcomeDigest)
ZWARepaymentRecordV2(bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 policyVersion)
ZWAEncryptionDomainV2Provisional(bytes32 scheme,uint256 hostChainId,address consumerContract,address inputSubmitter,bytes32 networkContext,bytes32 inputLayout)
ZWARepaymentSnapshotV2(uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,address issuer,bytes32 encryptionDomain,uint64 encryptedInputCount,bytes32 encryptedInputsDigest,uint64 issuedAt,uint64 expiresAt)
ZWAEligibilityResultV2(bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 snapshotVersion,bytes32 attestationDigest,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible)
ZWABorrowerConsentV2(uint256 chainId,address registry,address account,bytes32 borrowerCommitment,uint64 consentExpiry)
```

`typeHashes` in `credit-v2.json` holds the hash of the first seven.

## 10. Before any live waiver

`LIVE_WAIVERS_ENABLED` is `false`. While it is, no LIVE response can report a waiver
as available or applied, and `assertLiveConfig` refuses a configuration that turns
waivers on. Borrowing at the standard fee needs none of this.

All seven must be met. `waiverRequirements` in `shared/interface-groups.json` records
the state. Meeting them enables nothing by itself: Mahesh decides.

| Id | Requirement | Met |
|---|---|---|
| V01 | Market feasibility, by Vikram | No |
| A01 | Genuine Zama runtime feasibility, by Akshay: a real encrypt, compute and decrypt run | No |
| ENROLLMENT | Authenticated borrower enrollment | No |
| OUTCOMES | Authentic and complete finalized loan outcomes | No |
| INPUT_BINDING | Verified encrypted-input binding | No |
| CONSUMPTION | Authenticated eligibility consumption | No |
| ISSUER_TRUST | Issuer governance and a finality trust model | No |

### Known gaps that a later milestone must close

Neither is fixed in M00-R2. Each is an acceptance requirement: the milestone is not
done until the evidence exists.

**G1. Consent does not cover what the API says it covers.** Before A02 and A07.

- The API schema says that consent covers one borrower commitment **and one policy
  version**. The fixture service stores and checks consent by commitment only. It
  accepts `policyVersion` and never compares it, so consent to one policy would also
  serve the next.
- `ZWABorrowerConsentV2` is a different consent. It covers linking an account to a
  commitment, and says nothing about a credit check or a policy.
- Accept when: the scope is decided and written down once; consent is stored and
  checked with exactly that scope; a request under another policy version is refused
  without new consent; withdrawal is tested; and the user is shown the same scope.

**G2. The duplicate check costs quadratic gas.** Before A03 and A06.

- `CreditSnapshotV2.inputsDigest` compares every pair of identifiers. There is one
  identifier per record of the **whole** history, excluded records included, and the
  Solidity code has no limit of its own.
- Measured on a local EVM with synthetic identifiers. Only this function, no FHE:

  | Identifiers | Gas |
  |---|---|
  | 50 | 213,434 |
  | 100 | 836,719 |
  | 255 | 5,375,167 |
  | 500 | 20,587,935 |
  | 1,000 | 82,190,242 |
  | 2,000 | 328,438,820 |

- A borrower with a long history could therefore lose the credit check for good.
  Ordinary borrowing is not affected.
- Accept when: the check is linear, for example by requiring sorted identifiers or
  another way to show that they differ, or a record limit is enforced on chain;
  the limit comes from measurements on the real FHE runtime in A01; and a test at
  that limit stays inside a stated gas budget. Say what happens to a borrower whose
  history is longer.
