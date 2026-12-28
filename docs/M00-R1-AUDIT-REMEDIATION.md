# M00-R1 audit remediation

Tracks every finding of the independent audit of `47ce5d0` by its original ID.
The audit's own words are in
[AUDIT-REPORT.md](evidence/m00-audit/AUDIT-REPORT.md).

**No contract, circuit or FHE component was built.** RESOLVED means that the
interface, rule or test the finding asked for exists and passes locally. Rules for
future contracts were tested against test models. Every status here is ours and
waits for the independent re-audit.

Results refer to code commit `9a3857f`. In the tables, `sol:` tests are under
`contracts/test/conformance/` and `ts:` tests under `tests/`.

## Summary

| ID | Finding | Status | What remains |
|---|---|---|---|
| H1 | Encrypted inputs not tied to the signed history | RESOLVED | Runtime encoding is provisional: A01. Issuer honesty is trusted. |
| H2 | Loans without a due date cannot be represented | RESOLVED | V01 confirms real market behaviour |
| M1 | `try/catch` does not stop a broken verifier | RESOLVED | V10 must use the library |
| M2 | Funds can be trapped | RESOLVED | V03 and V05 must implement the interface |
| M3 | ZEC refund address bound to nothing | RESOLVED | Needs a unique database index in the real service |
| M4 | No API authorization | RESOLVED | The real service must implement it |
| M5 | Funded order cannot submit a new proof | RESOLVED | None |
| M6 | SELL fails when the price improves | RESOLVED | A seller can lower the fee with a low `minOutput`: V04 |
| M7 | Immediate revocation is only a comment | RESOLVED | V02 must pass the suite |
| M8 | Lending contract must check values it cannot read | RESOLVED | Commitment derivation: A02 |
| M9 | One loan can make a history unverifiable | RESOLVED | None |
| M10 | Credit farming cannot be limited later | RESOLVED | A minimum duration is **DEFERRED** to a policy decision |
| M11 | M01 obligations omit the main statement | RESOLVED | M01 builds it |
| L1 | Finality, hashes and issue time are the issuer's word | **DEFERRED** in part | Bounded and documented. Hashes stay trusted. |
| L2 | Circuit accepts recipient 0 and expiry 0 | RESOLVED | None |
| L3 | LIVE responses can contradict themselves | RESOLVED | None |
| L4 | A paused market cannot be reported | RESOLVED | None |
| L5 | Waiver accepts terms on another chain | RESOLVED | None |
| L6 | Late 1Click status is an illegal transition | RESOLVED | None |
| L7 | SELL must supply a ZEC refund address | RESOLVED | None |
| L8 | 14 mutations survive | RESOLVED | Independent review of the mutation list |
| L9 | `TRACE` crashes the fixture server | RESOLVED | None |

Nothing is OPEN. The original 14 order fields, the commitment, the CREATE2
derivation and the proof-input encoding are byte-identical to the audited files. A
test compares their hashes.

## HIGH

### H1. Encrypted inputs not tied to the signed history

- **Root cause.** The snapshot covered plaintext records only. The documents
  claimed that the history head also stopped invented encrypted values.
- **Correction.** Trusted-issuer model. The attestation now binds the exact
  encrypted-input identifiers, their number, the encryption domain, the issuer and
  an expiry, next to the history. A six-step acceptance order is fixed. The false
  claims are corrected, and the trust and privacy limits are stated.
- **Files.** `shared/src/credit/snapshot.ts`, `shared/src/credit/encrypted-inputs.ts`,
  `shared/solidity/CreditSnapshotV2.sol`, `shared/vectors/credit-v2.json`,
  `docs/M00-GROUP-B-CREDIT.md`, `docs/M00-THREAT-MODEL.md`,
  `docs/M00-ARCHITECTURE.md`.
- **Justification.** Checking plaintext on chain would make the inputs public, and
  nothing else can show that a ciphertext holds a true value. A01 has not run the
  Zama runtime, so the domain type has "Provisional" in its name.

| Required negative test | ts: `credit.test.ts` | sol: `CreditV2.conformance.t.sol` | Result |
|---|---|---|---|
| Substituted encrypted values | "H1: a valid signed snapshot with substituted..." | `test_SubstitutedEncryptedValuesAreRejected` | Rejected |
| Different borrower | "H1: a different borrower is rejected" | `test_SourceHistoryIsCheckedSecond` | Rejected |
| Different source contract | "H1: a different source contract or chain..." | `test_SourceHistoryIsCheckedSecond` | Rejected |
| Stale snapshot | "H1: stale and replayed attestations..." | `test_DomainAndVersionAreCheckedThird` | Rejected |
| Invalid issuer | "H1: an invalid issuer is rejected before..." | `test_IssuerIsAuthenticatedFirst` | Rejected |
| Incorrect history commitment | "H1: an incorrect history commitment..." | `test_SourceHistoryIsCheckedSecond` | Rejected |
| Replayed attestation | "H1: stale and replayed attestations..." | `test_DomainAndVersionAreCheckedThird` | Rejected |
| Incorrect encryption domain | "H1: an incorrect encryption domain..." | `test_DomainAndVersionAreCheckedThird` | Rejected |

### H2. Loans without a due date cannot be represented

- **Root cause.** Terms rejected `dueAt = 0`, and a repayment had to be on time or
  late, although flexible loans have no deadline.
- **Correction.** `deadlineKind` separates no deadline, a ZWA target and a market
  maturity. New outcome REPAID_NO_DEADLINE, excluded from both counts. Terms,
  including the deadline, are hashed and stored before opening. Every terminal loan
  is recorded.
- **Files.** `shared/src/credit/loan.ts`, `shared/src/credit/policy.ts`,
  `shared/solidity/LoanV2.sol`, `shared/src/api/schemas.ts`.
- **Tests.** ts: "a flexible loan can be repaid and recorded...", "a deadline cannot
  be added, moved, removed or relabelled after opening", "an outcome is never
  excluded because it is bad", "H2: a flexible loan can be quoted...". sol:
  `test_DeadlineBoundaryAndFlexibleLoans`, `testFuzz_ValidTermsCanAlwaysBeClosed`,
  `test_EveryTerminalOutcomeIsRecorded`.
- **Observed.** All pass. Any valid terms can be closed, over 512 fuzz runs.
- **Justification.** The agreed 80% threshold is unchanged. The policy is labelled a
  demonstration.

## MEDIUM

### M1. `try/catch` does not stop a broken verifier

- **Root cause.** `try/catch` still reverts the caller when the target has no code or
  its return data does not decode.
- **Correction.** `CreditVerifierCallV2`: gas-capped `staticcall`, pinned code hash,
  at most 32 bytes copied, exact return length and value, gas reserve for the loan.
- **Files.** `shared/solidity/CreditVerifierCallV2.sol`, `AGENTS.md`.
- **Tests.** sol: `CreditVerifierCallV2.t.sol`, `test_1_NoCode` to
  `test_8_StateChange` are the auditor's eight cases. Also
  `test_ReturnLengthMustBeExact`, `test_ReturnDataBombsCostOnlyTheCap`,
  `test_GasExhaustion`, `test_PrecompileCannotBeConfigured`,
  `test_ReplacedCodeLosesTheWaiver`, `testFuzz_HonestVerifierIsNeverStarved`,
  `testFuzz_OnlyTheExactWordIsAccepted`.
- **Observed.** In every case the loan opens at the standard fee.
- **Justification.** A repository test forbids `try` and direct calls in release code.

### M2. Funds can be trapped

- **Root cause.** Expiry had no upper limit, and the refund rule was not separated
  from the checks for execution.
- **Correction.** Separate issue, execute and refund rules. Lifetime of 30 minutes to
  24 hours at issuance. The refund rule takes only the order, domain, clock and
  execution record. SELL refunds must go to the proven recipient. The factory
  interface requires immutability and a permanent execution record.
- **Files.** `shared/src/order-policy.ts`, `shared/solidity/OrderPolicyV1.sol`,
  `shared/solidity/IOrderFactoryV1.sol`, `shared/vectors/order-policy-v1.json`.
- **Tests.** sol: `test_RefundOfAPrefundedAddressWithEverythingBroken`,
  `test_EachFailureStopsExecutionButNotTheRefund`,
  `test_OrdersThatCouldNotBeIssuedAreStillRefundable`,
  `test_ExecutionIsRecordedForEver`, `testFuzz_ExecuteAndRefundNeverOverlap`,
  `test_IssuerRestrictionHoldsTheRefundUntilItIsLifted`. ts: `order-policy.test.ts`,
  "the refund rule has no parameter that could block a refund".
- **Observed.** All pass, with a test model of the factory.
- **Justification.** No order field changed. A restriction by the asset issuer still
  holds a refund. ZWA must not bypass that.

### M3. ZEC refund address bound to nothing

- **Root cause.** The order encoding has no field for a Zcash address, and the
  service did not store one.
- **Correction.** `ZWAFundingRequestV1` binds the address, route and owner to the
  commitment. A different request for the same order is refused.
- **Files.** `shared/src/funding-request.ts`, `service/src/fixture-api.ts`,
  `shared/src/api/schemas.ts`.
- **Tests.** ts: "M3: the same order with another ZEC refund address is refused",
  "the same order cannot be resubmitted with another refund address, route or owner",
  "the response never repeats the owner or the ZEC refund address".
- **Observed.** 409 where the audit saw 200.
- **Justification.** The address stays private, and the order keeps 14 fields.

### M4. No API authorization

- **Root cause.** The contract never said who may call a route.
- **Correction.** Signed requests bound to origin, method, path and body, with a
  5-minute limit and single-use nonces. Each route has a named principal. A
  non-owner gets 404. Private and public data are listed separately.
- **Files.** `shared/src/authorization.ts`, `shared/src/signature.ts`,
  `shared/src/api/schemas.ts`, `service/src/fixture-api.ts`.
- **Tests.** ts: four tests named "M4: ...", "every route has a principal, and
  private routes are never public", "nobody else can use a borrower commitment or
  read its checks", `funding-authorization.test.ts`.
- **Observed.** Unsigned, forged, expired, changed and repeated requests are refused.

### M5. Funded order cannot submit a new proof

- **Root cause.** The state machine had no event for a replacement.
- **Correction.** `PROOF_REPLACED` in the four states that may still execute. The
  commitment, recipient, policy root and expiry cannot change.
- **Files.** `shared/src/order-state.ts`, `shared/src/proof-submission.ts`,
  `service/src/fixture-api.ts`.
- **Tests.** ts: `proof-submission.test.ts`, "M5: a funded order accepts a
  replacement proof and keeps its commitment".
- **Observed.** Accepted where the audit saw 409. Refused after expiry.

### M6. SELL fails when the price improves

- **Root cause.** The fee rule reverted when the fee passed `maxFee`.
- **Correction.** `actualFee = min(calculatedFee, maxFee)`. The loan fee is deducted
  from the disbursement: 250 owed, 248.75 received, 1.25 fee. A waiver sets only
  ZWA's fee to zero.
- **Files.** `shared/src/fees.ts`, `shared/solidity/ProtocolFeesV1.sol`,
  `shared/vectors/fee-application-v1.json`.
- **Tests.** sol: `testFuzz_ABetterPriceNeverHurtsTheSeller`, `test_SellVectors`,
  `test_LoanDisbursementVectors`, `testFuzz_LoanDisbursementAddsUp`. ts:
  `fees.test.ts`, "250 USDT: 1.25 fee from the disbursement...".
- **Observed.** All pass. The auditor's 101 USDT case now settles.
- **Justification.** `fees-v1.json` is unchanged. The 14 fields stay.

### M7. Immediate revocation is only a comment

- **Root cause.** The interface covered reading roots and not changing them.
- **Correction.** `IRootRegistryAdminV1` with functions, events, roles and errors.
  Zero grace by default. A revocation retires every earlier root in the same
  transaction. A root value is used once.
- **Files.** `shared/solidity/IRootRegistryAdminV1.sol`, `IRootRegistryV1.sol`,
  `shared/src/root-registry.ts`, `suites/RootRegistryConformance.sol`.
- **Tests.** sol: `test_DefaultRotationHasNoGrace`,
  `test_RevocationInvalidatesEveryPreviouslyAcceptedRoot`,
  `test_RetiredRootsCannotBeReactivated`, `test_EachRoleCanDoOnlyItsOwnJob`,
  `testFuzz_NothingRevokedIsEverAcceptedAgain`.
- **Observed.** All pass, with a test model. The suite is reusable for V02.

### M8. Lending contract must check values it cannot read

- **Root cause.** No interface mapped an account to its commitment or exposed the
  accepted snapshot.
- **Correction.** `IBorrowerRegistryV2`, `ILoanOutcomeSourceV2` and
  `ICreditSnapshotSourceV2`. The mapping is permanent. An account must sign its
  enrollment. Reorganization behaviour is defined.
- **Files.** `shared/solidity/ICreditSourcesV2.sol`,
  `suites/BorrowerRegistryConformance.sol`, `suites/LoanOutcomeSourceConformance.sol`.
- **Tests.** sol: `test_EnrollingAgainCannotResetAHistory`,
  `test_EveryAccountMustConsent`, `test_AllAccountsOfABorrowerShareOneHistory`,
  `test_SuspendedBorrowersAreStillRecorded`. ts: "M8: after a reorganization the old
  attestation no longer matches".
- **Observed.** All pass, with test models.
- **Justification.** Farming, self-lending, unequal principals, Sybil enrollment and
  unenforceable targets are documented as **not solved**, in Group B, section 7.

### M9. One loan can make a history unverifiable

- **Root cause.** The history was tied to one token, the two languages had different
  rules, and nothing defined a correction.
- **Correction.** Each record names its token and decimals. A loan in another asset
  stays in the history and is excluded from the score. Corrections append and name
  the record they replace. `recordVersion` is checked.
- **Files.** `shared/src/credit/loan.ts`, `policy.ts`, `snapshot.ts`,
  `shared/solidity/LoanV2.sol`, `shared/vectors/credit-v2.json`.
- **Tests.** sol: `test_OutcomeRulesAgreeWithTypeScript`, `test_CorrectionRules`,
  `test_CorrectionsCannotMoveARecordOrInventOne`. ts: "M9: a loan in another asset
  stays in the history...", "corrections name what they replace...".
- **Observed.** TypeScript, Solidity and a separate Python script agree on all 900
  combinations. 27 are accepted.

### M10. Credit farming cannot be limited later

- **Root cause.** Records had no opening time.
- **Correction.** `openedAt` is required, stored at opening and compared.
- **Files.** `shared/src/credit/loan.ts`, `shared/solidity/LoanV2.sol`.
- **Tests.** sol: `test_FactsFixedAtOpeningCannotChange`. ts: "every invalid outcome
  is rejected with the error Solidity uses".
- **Observed.** Pass.
- **Justification.** RESOLVED for the encoding. Using it, and counting small
  defaults, changes the agreed policy. Those are proposals in Group B, section 7.

### M11. M01 obligations omit the main statement

- **Root cause.** The specification listed input ranges and not what is proven.
- **Correction.** [M01 statement](M01-ELIGIBILITY-STATEMENT.md): six mandatory parts,
  the constraint list, how each public input takes part, what is checked outside the
  circuit, and the tests M01 must deliver.
- **Files.** `docs/M01-ELIGIBILITY-STATEMENT.md`, `circuits/README.md`.
- **Tests.** None possible until the circuit exists. The interface circuit is labelled
  interface-conformance only.
- **Observed.** NOT APPLICABLE.

## LOW

| ID | Root cause | Correction and files | Regression test | Observed |
|---|---|---|---|---|
| L1 | The consumer cannot see block or transaction hashes | The claimed block may not exceed the consumer's own finalized block. Attestation times are bounded. The rest is documented as trusted. `snapshot.ts`, `CreditSnapshotV2.sol` | ts: "L1: the issuer cannot claim a finalized block..." | Rejected. **Invented hashes are still accepted**, by design. |
| L2 | The circuit checked upper bounds only | Inverse constraints on `recipient` and `orderExpiry`. `order_public_inputs_v1.circom` | ts: "constraints reject a ...", "roots, recipient and expiry are constrained to be nonzero" | Rejected at R1CS level |
| L3 | Fields were validated one at a time | `orderContradictions` over the whole view. `schemas.ts` | ts: "LIVE contradiction is refused: ..." | Each contradiction gives its own message |
| L4 | The flag was a literal `true` | Market status and a market-only reason. `schemas.ts` | ts: two tests named "L4: ..." | A paused market can be shown |
| L5 | Terms and destination chain were never compared | `evaluateWaiver` compares them. `eligibility.ts` | ts: "waiver denied: ..." | Denied |
| L6 | Statuses were mapped without the order's state | `providerUpdate`, defined for all states and statuses. `order-state.ts` | ts: "every 1Click status is safe in every state...", "an expired order that was paid late..." | Leads to a refund |
| L7 | One funding shape for both directions | Route per direction. SELL uses a direct transfer. `funding-request.ts`, `schemas.ts` | ts: tests named "L7: ..." | A SELL with a Zcash address is refused |
| L8 | Missing tests, and one weak scanner rule | Tests for all 14. New scanner that never prints a value. Mutation tool in the repository. `scripts/` | `npm run test:mutations` | 26 of 26 caught |
| L9 | `TRACE` made the `Request` constructor throw | Method allowlist and handled errors. `fixture-server.ts` | ts: two tests named "L9: ..." | 405, and the server keeps running |

## INFO and decisions

| Item | Action |
|---|---|
| "13-byte probe" is 22 bytes | Corrected. The Python check now asserts 22. |
| Redeployment after self-destruct | Permanent execution record in `IOrderFactoryV1` and a test |
| Decision 1, 14 fields and fee currency | Kept |
| Decision 2, proof for SELL | Kept, with `refundTo == recipient` |
| Decision 3, root grace | Zero by default. Up to one hour for additions only. |
| Decision 4, fees | Rates kept. The loan fee is deducted from the disbursement. **The fee recipient is still not named.** |
