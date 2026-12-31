# V00 repository and contract baseline

Date: 2026-12-29
Branch: `arena/ff3ae0a1-zwa-bnb`
Baseline HEAD: `5238b412376209ae9fd39ab69caa4fc45b1df11c`
Baseline committed tree: `56fb54c94886f737be02d106f6e14a0b5710a4bd`

## Result

The baseline inventory was completed locally. This is not an independent audit or
Mahesh's acceptance. The original V00 instruction also requested no commits; the
handoff record is therefore kept separate from the implementation candidate.

## Inventory

The starting committed tree contained the shared TypeScript and Solidity interfaces,
vectors, tests, test-only conformance models, fixture service, circuits interface,
credit interface, ownership rules, and audit/handoff documents. It did not contain a
production order factory, verifier, wallet integration, frontend, deployment, or
real trading/lending adapter.

Relevant paths:

| Path | Baseline role |
|---|---|
| `shared/` | Frozen/provisional canonical interfaces, vectors, and interface hashes |
| `contracts/test/conformance/` | Unmodified conformance suites and test-only reference models |
| `contracts/src/registry/` | Vikram-owned V02 implementation candidate added during this session |
| `contracts/test/registry/` | Vikram-owned conformance adapter added during this session |
| `app/`, `service/`, `circuits/`, `credit/` | Other owners' paths; not implemented by this work |
| `docs/evidence/` | Audit record; not edited or published |
| `docs/protocol/` | Vikram-owned V00–V02 handoff records |

The starting manifest contained 153 files. Its SHA-256 digest is recorded in
`v00-START.md` using base64 so the repository secret scanner does not treat the
digest as a possible credential. No existing files were discarded.

## Baseline commands and results

The first baseline attempt could not run the complete suite because Foundry, cast,
and circom were unavailable. After installing the pinned temporary toolchains and
initializing the existing forge-std submodule, the current local checks were run
with the offline solc/circom wrappers described in `v02-REPORT.md`.

- `npm test` after the registry candidate and after removing the temporary synthetic
  experiment: PASS — TypeScript 552; circuits 18; Solidity 115 across 9 suites; cast
  84; independent vectors 260 matched/0 mismatched; secret scan PASS over 157 files.
- `forge test --match-contract VikramRootRegistryConformanceTest -vvv`: PASS — 14
  passed, 0 failed, including the 512-run fuzz test.
- `npm run test:cast`: PASS — 84 passed, 0 failed.
- `python3 -I scripts/verify-vectors-independent.py`: PASS — 260 matched, 0
  mismatched.
- Full `npm run test:mutations -- --jobs=2`: **INCOMPLETE**; the unmodified control
  passed all 8 checks, but the run was stopped before mutation results. See
  `v02-REPORT.md`; this must not be inferred from the scoped run.

The temporary synthetic lifecycle experiment was removed because purchase,
collateral, borrow, repayment, and lender operations belong to later V03–V09 gates,
not to this V00/V01/V02 baseline inventory.

## Proposed path map and open questions

- V01: `contracts/test/fork/` and `docs/protocol/markets/`; needs an approved
  read-only RPC endpoint and verified candidate asset/market addresses.
- V02: `contracts/src/registry/`, `contracts/test/registry/`, and
  `docs/protocol/`; the current candidate implements the frozen root interface only.
  Asset/route allowlists, caps, pause behavior, and circuit-facing policy remain
  dependent on V01 and an approved policy decision.
- V03–V07: trading/order work; not started here.
- V08–V10: lending and credit integration; not started here.

Questions for Mahesh: approve the exact V00 baseline and candidate diff; supply or
approve a read-only BNB Chain RPC endpoint and verified candidate assets; decide the
root lifetime/rotation proposal and pause-resume ownership; and identify any
owner-approved substitute for NVDAB. No answer is assumed in this record.

## Not run

Independent V00 audit, Mahesh acceptance, remote Git changes, deployment, signing,
broadcast, funded transactions, and real market trades were NOT RUN.
