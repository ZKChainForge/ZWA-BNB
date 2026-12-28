# M00-R1 test report

Date: 28 December 2026. Code commit: `9a3857f` on local branch
`m00-r1-remediation`. The commit after it adds documents and one test file that
checks them. Machine: macOS on Darwin 25.2.0, Node 24.24.0, Foundry 1.7.1, Solidity
0.8.39, circom 2.2.2, Python 3.11.8.

All results are **local and synthetic**. No fork, testnet or mainnet transaction,
signature or deployment was made.

## Results

From a fresh local clone, after `git submodule update --init` and `npm ci`:

| Check | Command | Result |
|---|---|---|
| Everything below except mutations | `npm test` | 10 of 10 PASS |
| Type check | `npm run typecheck` | Pass |
| Vectors match the generator | `npm run vectors:check` | Pass |
| Interface hashes match | `npm run groups:check` | Pass |
| TypeScript | `npm run test:ts` | **411 passed, 0 failed, 0 skipped** |
| Circuit | `npm run test:circuits` | **18 passed, 0 failed, 0 skipped** |
| Solidity | `npm run test:solidity` | **99 passed, 0 failed, 0 skipped**, 8 suites |
| Solidity format | `forge fmt --check contracts/src contracts/test shared/solidity` | Pass |
| Digests recomputed with `cast` | `npm run test:cast` | **83 matched, 0 failed** |
| Digests recomputed in Python | `npm run test:independent` | **257 matched, 0 mismatched** |
| Secret scan | `npm run check:secrets` | 132 files, nothing found |
| Mutations | `npm run test:mutations` | **191 of 191 caught** |

The document commit adds 5 TypeScript tests, which makes 416.

Fuzz tests use 512 runs and a fixed seed. The Python check has its own Keccak,
imports nothing from the repository, and restates the credit policy and outcome
rules from the documents. It started as the auditor's script.

`forge build` prints lint warnings about timestamps, casts and shifts. None is an
error, and none was suppressed.

## Mutations

Each mutation runs in a private copy. The runner first checks that an unmodified copy
passes. File hashes are switched off in the copies, because they notice every edit
and would hide a missing test.

| Group | Source | Baseline `47ce5d0` | Now |
|---|---|---|---|
| R | The original 25 | 25 of 25 | **25 of 25** |
| A | The auditor's 26 | 12 of 26 | **26 of 26** |
| N | New for M00-R1 code | | **140 of 140** |

**The 14 former survivors are all caught:** `dueAt = 0` in Solidity and in TypeScript,
offer expiry, result expiry boundary, finality boundary, record cap, per-record
policy, LIVE waiver without a result, unsigned calls in fixtures, refund in fixtures,
production guard, listening address, range by `assert`, and a bare hex key.

**Retargeted.** 12 of the 51 inherited mutations point at new code, because version 1
credit was withdrawn or the function moved. Names and intent are unchanged. Each has
a `note` in `scripts/mutation/mutations.ts`.

**First run.** 5 mutations survived it: one of the auditor's 14 (unsigned calls in
fixtures) and four new ones. Each showed a real test gap, and each gap was closed:

| Survivor | Gap |
|---|---|
| Unsigned calls in fixtures | The test's call was malformed, so it was refused for the wrong reason |
| Snapshot input count, TypeScript and Solidity | No case had a wrong count with a matching digest |
| Loan terms hash not compared | No case changed a fact that only the hash covers |
| Paused market looks open | The case also broke another rule |

**Invalid or equivalent**, removed from the list:

| Mutation | Why | Replaced by |
|---|---|---|
| `delegatecall` in the verifier call | Does not compile in a `view` function. The compiler enforces it. | `test_8_StateChange` covers the behaviour |
| Drop the length check in `assertAdditionsOnly` | Equivalent. The comparison of each leaf already fails. | The redundant check was deleted, and the comparison itself is mutated |

**We chose these mutations ourselves.** The re-auditor should review the list, the 12
notes and the two exclusions, and add their own.

## Original M00 tests against the new code

The unmodified test files of `47ce5d0` were run in a scratch clone:

| File | Result | Reason for a failure |
|---|---|---|
| `boundaries`, `create2`, `order`, `proof-inputs`, circuits, `OrderV1.conformance` | 5, 17, 58, 11, 13 and 15 passed. **All pass.** | |
| `fees` | 12 of 13 | M6: a SELL fee above `maxFee` is capped and no longer reverts |
| `order-state` | 7 of 8 | M5: `PROOF_REPLACED` keeps an order in `AWAITING_PAYMENT`. The new test requires that it never moves the order. |
| `fixture-api` | 2 of 23 | M4: private routes need a signature. H2, M3 and L7 changed request bodies. |
| `credit`, `CreditV1.conformance` | Do not compile | H1, H2, M9: version 1 types are withdrawn |

`credit-v1.json` is unchanged, and `cast` and Python still verify it.

## Problems found while testing

- **`npm ci` failed in a fresh clone** although the working tree passed. A stale
  version made npm look for `@zwa/shared` on the public registry, where anybody could
  publish that name. Fixed, with a test. The fresh-clone step is what found it.
- **The mutation runner leaked state.** Foundry saves counterexamples and replays
  them, which could have helped catch the next mutation. The runner's own check
  stopped that run. It now clears them, and the run was repeated.
- **Commit `667c4ab` alone fails the old secret scan.** It adds the auditor's
  `mut.py`, which contains an example key fragment on purpose. The next commit
  replaces the scanner. Both later commits pass.

## Not run

| Check | Reason |
|---|---|
| The auditor's `circ/wit.cjs` and `circ/r1cs.py` | They need compiled files that were not preserved. The repository has its own R1CS tests. |
| Any eligibility proof | No circuit or key exists |
| Any FHE operation | Nothing from Zama was installed or run. Facts about it were read from published source. |
| Any factory, registry or loan contract | None exists. Test models only. |
| 1Click, wallets, BNB Chain RPC calls | Out of scope |
| The starter archive's and the original ZWA repository's tests | Unchanged by this phase |
| Linux and Windows | One macOS machine only |
