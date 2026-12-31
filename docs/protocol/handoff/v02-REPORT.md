# V02 root registry — local implementation report

Date: 2026-12-30 UTC
Branch: `arena/ff3ae0a1-zwa-bnb`
Baseline HEAD: `5238b412376209ae9fd39ab69caa4fc45b1df11c`

## Scope

Added only Vikram-owned implementation, test, and handoff files:

- `contracts/src/registry/RootRegistryV1.sol`
- `contracts/test/registry/RootRegistryV1.t.sol`
- `docs/protocol/handoff/v00-START.md`
- `docs/protocol/handoff/v00-REPORT.md`
- `docs/protocol/handoff/v02-REPORT.md`
- `docs/protocol/markets/v01-feasibility.md`
- `docs/protocol/markets/v01-source-review.md`

No file under `shared/`, `contracts/test/conformance/`, `tests/`, or the root
configuration was modified. The registry implements `IRootRegistryAdminV1` without
changing that interface. A temporary synthetic trading/lending experiment was removed
because those flows belong to later V03–V09 gates and are not V02 registry evidence.

## Implementation

The contract provides separate credential and policy domains and publishers, exact
version sequencing, one-time root values, expiry checks, role-separated administration,
additions-only grace capped at one hour, immediate revocation of earlier credential
roots, permanent retirement, and the specified events and read methods.

The new test contract inherits `RootRegistryConformance` unchanged and deploys
`RootRegistryV1` through its `_deploy` hook.

## Local toolchain

- Node `24.24.0`
- Foundry `1.7.1` (`forge` and `cast`)
- circom compiler `2.2.2` (reported by `circom2` npm package `0.2.22`)
- solc `0.8.39`
- Python 3

The tools were provisioned locally in ignored/temporary locations. The solc wrapper
was needed because the sandbox could not reach Foundry's solc download host. No
repository configuration was changed for that workaround.

## Commands and results

- `forge test --match-contract VikramRootRegistryConformanceTest -vvv`
  - **14 passed, 0 failed, 0 skipped**, including the 512-run revocation fuzz test.
- `npm test`
  - Typecheck: PASS
  - Vector checks: PASS
  - Interface groups: PASS
  - TypeScript: **552 passed, 0 failed**
  - Circuits: **18 passed, 0 failed**
  - Solidity: **115 passed, 0 failed** across 9 suites
  - Solidity formatting: PASS
  - Cast: **84 passed, 0 failed**
  - Independent Python vectors: **260 matched, 0 mismatched**
  - Secret scan: **157 files, nothing found**
- `npm run test:mutations -- --match=registry --jobs=2`
  - Unmodified control: all 8 checks passed
  - **9 of 9 selected registry-related mutations were BEHAVIORAL**
  - This was an earlier scoped run; the full-suite result is recorded below.
- Full mutation run with the local `PATH`, `FOUNDRY_SOLC=/tmp/arena-tools/solc-wrapper.sh`,
  and `FOUNDRY_OFFLINE=true` (`npm run test:mutations -- --jobs=2`):
  - The unmodified control passed all 8 checks.
  - **COMPLETE: 281 of 281 listed mutations evaluated; runner exit 0.**
  - Group R: **25 BEHAVIORAL**; group A: **26 BEHAVIORAL**; group N:
    **140 BEHAVIORAL**; group G: **89 BEHAVIORAL, 1 EQUIVALENT**.
  - Total: **280 BEHAVIORAL, 1 EQUIVALENT**. The equivalent mutation was
    `gate: age compared with >=` because at equal times both branches give `0`.
  - Earlier attempts stopped at the control because the copied Forge environment tried
    to download solc. The final run used the local compiler wrapper and offline mode;
    temporary mutation copies were removed and no tracked configuration was changed.
  - The current `npm test` was rerun after removing the temporary synthetic experiment:
    **115 Solidity tests across 9 suites**, with all other counts unchanged and the
    secret scan covering **157 files**.

## Limitations and open gates

- Local implementation and test evidence only; nothing was deployed or published.
- This candidate implements the frozen root registry interface only. V02's broader
  approved-asset/route allowlist, order cap, pause semantics, and refund-while-paused
  acceptance checks are **NOT RUN**; no such production trading contract was added.
  See `docs/protocol/markets/v01-feasibility.md` for the missing V01 inputs.
- The approved token list remains unfixed and waits for V01 market feasibility.
- The open question of who may end a guardian pause remains unchanged; this registry
  does not add pause or resume functionality. Separate administrator registration and
  a fixed 24-hour credential lifetime are not silently added to the frozen interface;
  the unchanged conformance suite uses a seven-day test lifetime.
- Independent audit and Mahesh's acceptance are still required before acceptance or
  any later integration.

Suggested local commit message, if separately authorized: `feat(zwa-bnb): v02 root registry`.
No commit or push was made by this report.
