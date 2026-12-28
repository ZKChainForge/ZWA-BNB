# M00 audit: BLOCKED

The order, address and proof-input encodings are sound, and I found no reason to change any of the 14 order fields. The credit encodings are not ready to freeze: two HIGH findings would force a V2 or undermine Akshay's and Vikram's work. There are no CRITICAL findings. V00, V01, A00 and A01 can start once you approve a baseline.

The repository is unchanged: HEAD is `47ce5d0`, the tree is clean, and nothing was committed or pushed.

## 1. Independent test results

I ran everything in a fresh clone with Node 24.24.0, Foundry 1.7.1 and circom 2.2.2.

| Check | Result |
|---|---|
| `git submodule update --init`, `npm ci`, `npm audit` | Pass, 0 vulnerabilities |
| `npm test` at `47ce5d0` and separately at `b22dfad` | All 8 checks pass at both |
| `npm run test:ts` | 190 passed, 0 failed, 0 skipped |
| `npm run test:circuits` | 13 passed, 0 failed, 0 skipped |
| `forge test`, cold cache | 24 passed, 0 failed, 0 skipped |
| `npm run test:cast` | 48 passed, 0 failed |
| `typecheck`, `vectors:check`, `check:secrets`, `forge fmt --check` | Pass |
| My own Python with its own Keccak, reading only the JSON vectors | 151 matched, 0 mismatched |
| My Solidity probes | 6 passed, including a 256-run field-binding fuzz test |
| The 25 reported mutations, rebuilt from their descriptions | 25 of 25 caught |
| 26 further mutations of mine | 12 caught, **14 survived the full `npm test`** |

The original mutation script is not in the repository, so I could not rerun it.

**Repository integrity**
- There are exactly two commits and 74 tracked entries: 73 files plus the forge-std submodule at v1.18.0.
- There is no remote, and I found no secrets, deployment artifacts or co-author lines.
- In the original ZWA repository, no file outside `.git` has changed since 03:00 today. Its Git index was touched at 03:42, which fits a `git status` refresh.

**Not run**
- The starter archive's 54 tests.
- The original ZWA repository's 15 tests and circuit compile.
- The BNB Chain read-only calls behind the token-decimals and opcode claims.

**What the 13 circuit tests prove**
- One checks signal order, six check that valid inputs pass through, and six check that out-of-range values are rejected.
- The compiled circuit has 6 public inputs, 0 private inputs and 486 constraints. Every public signal is constrained, but none is linked to another.
- It accepts the arbitrary inputs `1,1,0,0,0,0`. It proves nothing about eligibility, and the documents say so honestly.

## 2. Findings

### HIGH

**H1. Nothing ties the encrypted credit inputs to the signed history.**
- **Where:** `shared/solidity/RepaymentRecordV1.sol:21-35`, `shared/src/credit/record.ts:202-218`.
- **Problem:** The snapshot commits to plaintext record digests and has no field for the ciphertexts the FHE contract computes on. A valid signed snapshot could be submitted with encrypted values that say something else.
- **False claim:** `docs/M00-SHARED-INTERFACES.md:227-229` and `docs/M00-THREAT-MODEL.md:72` say the history head stops an issuer inventing loans. That holds only where the checker sees plaintext records.
- **Evidence:** Akshay's A03 task requires the issuer to attest that the ciphertext matches the source. Zama's input proof shows only that the sender knows the plaintext.

**H2. A loan without a due date cannot be represented, and Lista's standard loans appear to have none.**
- **Where:** `shared/src/credit/eligibility.ts:81`, `shared/src/credit/record.ts:80-85`, `shared/solidity/RepaymentRecordV1.sol:60-65`.
- **Problem:** Loan terms reject `dueAt = 0`. A repaid loan with no due date has no valid outcome, yet DEFAULT and LIQUIDATED are accepted, so only bad results can be recorded.
- **Impact:** A lending contract that calls `outcomeDigest` when an ordinary loan is repaid would revert.
- **Evidence:** Lista documents flexible loans as repayable at any time. Its 7, 14 and 30-day loans turn into flexible loans at term end, so lateness is not a market event there either.

### MEDIUM

| ID | Finding | Where |
|---|---|---|
| M1 | **`try/catch` does not stop a broken verifier blocking a loan.** Four cases revert the whole loan: no code at the address, a silent fallback, a short return, and a malformed `bytes4`. The borrower can still retry without a waiver. | `CreditEligibilityV1.sol:68`, `M00-SHARED-INTERFACES.md:270` |
| M2 | **Funds can be trapped.** Expiry has no upper limit, so an order with the maximum value is never refundable. The factory's checks are also not separated from the refund path, so a clock or token check at deployment could block refunds to a prefunded address. | `OrderV1.sol:73`, `M00-SHARED-INTERFACES.md:64-66` |
| M3 | **The ZEC refund address is bound to nothing.** Resubmitting the same order with a different ZEC address returns 200 and the same order, with no warning. The BNB `recipient` and `refundTo` cannot be substituted. | `schemas.ts:139-151`, `fixture-api.ts:138-146` |
| M4 | **The API has no authorization or ownership rules.** Nothing says who may read an order, submit its proof, or opt a borrower in or out of credit checks. | `schemas.ts:394-467` |
| M5 | **A funded order cannot submit a new proof after a root change.** Decision 3 depends on this, but the state machine has no path for it and the fixture returns 409. | `order-state.ts:77-80`, `fixture-api.ts:150` |
| M6 | **SELL orders fail when the price improves.** The sample order accepts 100 USDT gross and rejects 101, because the fee then exceeds `maxFee`. | `fees.ts:35-45` |
| M7 | **Immediate revocation is only a comment.** No rotation function, event or permanent retirement of old roots is specified. | `IRootRegistryV1.sol:10-12` |
| M8 | **The lending contract must check values it cannot read.** No interface maps a borrower address to its commitment or exposes the current record version. Without that mapping, a borrower could reset a bad history, or someone could add bad loans to another's. | `RepaymentRecordV1.sol:108-123`, `CreditEligibilityV1.sol:65-67` |
| M9 | **One loan can make a history permanently unverifiable.** A single loan in another token rejects the whole history. Solidity also accepts outcomes that TypeScript rejects. No correction mechanism exists, and `recordVersion` is never checked. | `record.ts:380`, `RepaymentRecordV1.sol:58-67` |
| M10 | **Credit farming cannot be limited later.** Records have no opening time, so a minimum loan duration can never be enforced. | `RepaymentRecordV1.sol:7-18` |
| M11 | **The M01 obligations omit the main statement.** They do not require credential membership, holder ownership, or satisfying the policy behind `policyRoot`. | `M00-SHARED-INTERFACES.md:113-118` |

On M10, three 100 USDT loans cost 1.50 USDT in ZWA fees, which pays for itself on any waived loan above 300 USDT. Fifty defaults just under 100 USDT plus three good loans still count as eligible. So does a 1,000,000 USDT default plus four good 100 USDT loans.

### LOW

| ID | Finding | Where |
|---|---|---|
| L1 | Finality, block hashes, transaction hashes and issue time are only the issuer's word. Invented values were accepted, though the outcomes themselves stay protected by the head. | `record.ts:383-392` |
| L2 | The circuit accepts recipient 0 and expiry 0, but the spec says both start at 1. The Solidity packing rejects them. | `order_public_inputs_v1.circom:32-36` |
| L3 | LIVE responses can contradict themselves, such as COMPLETED with no receipt, or REJECTED with funding shown. | `schemas.ts:200-207` |
| L4 | `standardBorrowingAvailable` must always be `true`, so a paused market cannot be reported. | `schemas.ts:382` |
| L5 | The waiver rule accepts loan terms on chain 56 with a result destined for chain 97. | `eligibility.ts:235-246` |
| L6 | A late 1Click status on an expired order maps to an illegal transition. | `order-state.ts:118-135` |
| L7 | A SELL order must supply a ZEC refund address, and its funding step cannot be expressed. | `schemas.ts:139-165` |
| L8 | 14 of my mutations survive. They include dropping the offer-expiry check, letting fixtures show a refund or receipt, removing the production guard, and committing a bare hex key. | `tests/`, `scripts/check-secrets.sh` |
| L9 | An HTTP `TRACE` request crashes the local fixture server. | `fixture-server.ts:33` |

### INFO

- The "13-byte probe" at `M00-SHARED-INTERFACES.md:84` is 22 bytes.
- An order contract that self-destructs in its creation transaction can be redeployed at the same address. Vikram should track execution in the factory.

### Areas that passed

- All 14 order fields are bound, with correct order, widths and domain separation.
- CREATE2 predictions match real local deployments.
- The digest split is lossless, and fees round down correctly.
- The six mandatory credit cases and 6, 8 and 18-decimal amounts are correct.
- Changing any loan term, or any value the lender expects, denies the waiver.
- Fixtures cannot show a payable address, a transaction or a waiver.
- No plaintext calculation is presented as FHE.

### Revocation

- **Can a revoked credential stay authorized?** Yes: until the new root is on chain, and for up to an hour if the old root is wrongly given grace.
- **Recommendation:** make zero grace the default, and allow a window only for rotations explicitly marked as additions.
- **Recovery for a funded order:** a revoked buyer waits until expiry for the `refundTo` refund. Other buyers need a new proof, which M5 currently prevents.

## 3. Reproduction

The probes are outside the repository. The scratch folder is temporary, so copy anything you want to keep.

| Findings | How to reproduce |
|---|---|
| H1 | Read the field list in `REPAYMENT_SNAPSHOT_V1_FIELDS`; no entry covers ciphertexts |
| H2, M2, M3, M5, M6, M9, M10, L1, L3 to L7 | `node /private/tmp/claude-501/s/731732943717/scratchpad/audit/adv.mts` |
| H2, M1, M2, M9 | `forge test -vv` in `/private/tmp/claude-501/s/731732943717/scratchpad/audit/adv` |
| Redeployment note | Same folder: `forge test --isolate --match-contract RedeployTest` |
| L2 and circuit results | `node wit.cjs`, then `python3 r1cs.py`, in `/private/tmp/claude-501/s/731732943717/scratchpad/audit/circ` |
| L8 | `python3 /private/tmp/claude-501/s/731732943717/scratchpad/audit/mut.py /private/tmp/claude-501/s/731732943717/scratchpad/audit` |
| L9 | `npm run fixture-api`, then `curl -X TRACE http://127.0.0.1:8787/markets` |
| Vector recomputation | `python3 /private/tmp/claude-501/s/731732943717/scratchpad/audit/indep.py shared/vectors` from the repository root |

M4, M7, M8 and M11 are missing specifications, confirmed by reading the cited lines.

## 4. Required corrections before freeze

**Credit encodings**
1. **H1:** choose one design and correct the claim.
   - The contract checks plaintext records and then encrypts them. This is sound, but the inputs are public.
   - The snapshot commits to the ciphertexts, and the issuer is disclosed as trusted for their contents.
2. **H2:** choose one approach.
   - ZWA sets its own due date in the loan terms, and the outcome binds to those terms.
   - Add a "repaid, no due date" outcome and allow `dueAt = 0` in the terms.
3. **M10:** add an opening time to the loan outcome, and decide how small defaults count.
4. **M8, M9:** add a borrower-commitment lookup, define corrections, and make both languages reject the same outcomes.

**Rules and documents (no order field changes)**

5. **M1:** replace `try/catch` with a gas-capped low-level `staticcall` that checks for exactly 32 returned bytes. My version opened the loan in all eight cases.
6. **M2:** set a maximum expiry when the address is issued. State that deployment and refund need only structural and domain checks, and that the factory cannot be upgraded.
7. **M3, M4, M5:** reject a changed ZEC refund address, define order ownership, and allow a replacement proof while funded.
8. **M6, M7, M11:** cap the SELL fee at `maxFee` instead of reverting, specify root rotation, and complete the M01 statement.

The LOW findings can follow, but fix the test gaps in L8 before relying on the suite as a gate.

## 5. The four architecture decisions

| # | Decision | My view |
|---|---|---|
| 1 | 14 fields, fees in settlement currency | **Accept.** Fix M6 as a rule; no field changes. |
| 2 | Proof required for SELL | **Accept, with one addition.** An expired SELL returns the stock token to `refundTo`, which the proof does not cover. Require it to be an approved address, or accept that openly. |
| 3 | Root grace | **Tighten.** Use zero grace by default, and fix M5 first. |
| 4 | 0.20% and 0.50%, rounding down | **Accept the rates and rounding.** Name the fee recipient, and state whether the loan fee is deducted from the principal or added to the debt. |

## 6. Readiness

| Task | Status |
|---|---|
| Vikram V00 | **Ready** once you approve a baseline |
| Vikram V01 | **Ready** once he has a read-only RPC and your candidate asset list. It should settle the due-date question first. |
| Akshay A00, A01 | **Ready** after approval. A01 should also test the H1 design choice. |
| Akshay A02, A03 | **Not ready:** blocked by M8 and H1 |
| Mahesh M01 | **Conditionally ready.** The public inputs are stable; write the full circuit statement (M11) first. The credit findings do not affect it. |

## 7. Final recommendation: BLOCKED

Vikram's and Akshay's handbooks allow no unresolved HIGH findings, and both of these affect encodings that others will build on.

The quickest route is to split the freeze. Approve the order, address and proof-input encodings after corrections 5 to 8, and keep the credit types marked "proposed" until V01 and A01 report. That lets the trading work start without locking in the credit problems.

I also read the plan and handbook PDFs in your Downloads folder for task requirements.

Sources: [Zama encrypted inputs](https://docs.zama.org/protocol/solidity-guides/smart-contract/inputs), [Lista fixed-rate and term loans](https://docs.bsc.lista.org/introduction/lista-lending/fixed-rate-and-term-loans.md), [Lista broker reference](https://docs.bsc.lista.org/for-developer/lista-lending/broker-reference.md), [Lista borrowing guide](https://docs.bsc.lista.org/user-guide/lista-lending/borrowing-and-repaying.md), [Solidity control structures](https://docs.soliditylang.org/en/latest/control-structures.html), [Solidity forum on try/catch](https://forum.soliditylang.org/t/what-solidity-try-catch-actually-catches/3705)