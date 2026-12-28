# M00-R1 implementation report

Date: 28 December 2026. Baseline `47ce5d04e9ad7770d31ac876e5927ce8eb877462`. Local
branch `m00-r1-remediation`. The remote `origin` is the public repository
`https://github.com/Maheshsiddu29/ZWA-bnb.git`, added after the remediation and still
empty. Nothing was pushed, merged, deployed, signed or broadcast.

**Result:** 22 of 22 findings are addressed: 21 RESOLVED, and L1 DEFERRED in part. An
independent re-audit has not happened yet, so M00 stays **unapproved**.

## Readiness recommendations

These are our own recommendations. They do not replace the re-audit.

| # | Subject | Recommendation | Reason |
|---|---|---|---|
| 1 | **Trading interface freeze** (Group A) | **Ready for approval after the re-audit** | Encodings unchanged and verified again. M1 to M7 rules exist with tests. Name a fee recipient before V04. |
| 2 | **Credit interface freeze** (Group B) | **Do not freeze** | V01 may change deadlines, and A01 may change the encrypted-input encoding |
| 3 | **Vikram V02** (registry) | **Ready once Group A is approved** | Interface, events, roles and a reusable suite exist. The approved token list also needs V01. |
| 4 | **Akshay A02** (enrollment and records) | **Design may start. Do not finish before A01.** | M8 interfaces and a suite exist. Commitment derivation and contract-wallet consent are open. |
| 5 | **Mahesh M01** (circuit) | **Ready once Group A is approved** | Public inputs are stable and the full statement is written. Credit work does not affect it. |

## Commits

| Commit | Content |
|---|---|
| `667c4ab` | Audit evidence, unchanged |
| `d3051bb` | Interfaces, vectors, fixture service, tests, tooling |
| `9a3857f` | Mutation tests |
| The commit with this file | Documents and `tests/docs.test.ts` |

## What changed

| Section | Delivered |
|---|---|
| R1-00 | Evidence with checksums, and a finding tracker |
| R1-01 | Issuer attestation over the exact encrypted inputs, six-step check |
| R1-02 | Deadline kinds, REPAID_NO_DEADLINE, terms bound before opening |
| R1-03 | Bounded verifier call |
| R1-04 | Separate issue, execute and refund rules. Factory interface. |
| R1-05 | Funding request, signed API requests, proof replacement |
| R1-06 | SELL fee cap, loan fee deducted from the disbursement |
| R1-07 | Registry administration interface and conformance suite |
| R1-08 | Borrower registry, corrections, reorganizations, one rule set in both languages |
| R1-09 | M01 statement. **No circuit.** |
| R1-10 | L1 to L9, configuration guards, redaction, new secret scanner, mutation tool |
| R1-11 | Groups A and B with separate status, hashes and an import rule |

Version 1 credit types are withdrawn and replaced by version 2 with new names and new
vectors. `credit-v1.json` is kept unchanged. No package or toolchain version changed,
and no dependency was added.

## Choices for you to confirm

The task left these open. Each can change without touching the order encoding.

| Choice | Value | Consequence |
|---|---|---|
| Longest order lifetime | 24 hours | Longest wait before a refund opens |
| Shortest order lifetime | 30 minutes | Leaves time for a conversion and one new proof |
| SELL refund address | Must equal `recipient` | A seller cannot name another approved address |
| Largest root grace | 1 hour, additions only | Zero unless requested |
| Attestation lifetime | 24 hours | Limits a leaked attestation |
| REPAID_NO_DEADLINE | Excluded from both counts | Flexible loans cannot earn or cost a waiver |
| Order access | One client-held key per order | Losing it loses the private view, never the funds |

**Still needed from you:** the fee recipient address, and a decision on the scoring
proposals in [Group B, section 7](M00-GROUP-B-CREDIT.md#proposed-scoring-changes-not-adopted).
None of the proposals is implemented, and the 80% threshold is unchanged.

## Known limits

- **A dishonest or compromised credit issuer can cause false waivers.** Contracts
  cannot detect it. The loss is limited to ZWA's fee.
- **Repayment history is public** on BNB Chain. FHE does not change that.
- **The credit policy can be farmed.** It is a demonstration, not underwriting.
- A seller who sets `minOutput` far below the market pays less than 0.20%.
- An asset issuer can block a refund of its own token. ZWA does not bypass that.
- The registry cannot tell a removal from an addition. The publisher is trusted.
- Contract rules were tested with test models. They prove that the rules are
  consistent and testable, not that a future contract is correct.
- Zama facts come from reading published source, not from running it.

## For the re-auditor

1. Start with the [finding tracker](M00-R1-AUDIT-REMEDIATION.md).
2. Run `npm test` and `npm run test:mutations` in a fresh clone.
3. Please challenge our own choice of mutations, the two excluded ones, and the test
   models in `contracts/test/conformance/reference/`.
4. Check `git diff 47ce5d0 -- shared/src/order.ts shared/src/create2.ts
   shared/src/proof-inputs.ts shared/solidity/OrderV1.sol`. It must be empty.
