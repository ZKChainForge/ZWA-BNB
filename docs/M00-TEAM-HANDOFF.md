# M00 team handoff

> **Historical.** This document is superseded. It names withdrawn version 1 credit types and recommends
> `try/catch`, which is wrong. **Use the [M00-R1 team handoff](M00-R1-TEAM-HANDOFF.md).**

Read [Shared interfaces](M00-SHARED-INTERFACES.md) and `AGENTS.md` first. Start
only after Mahesh approves M00 and gives you a baseline commit.

## Start here, both of you

```sh
git submodule update --init
nvm use            # Node 24.24.0
npm ci
npm test           # every line must say PASS
```

You also need Foundry 1.7.1 and circom 2.2.2. Record the result and the commit in
your first report. If anything fails on a clean checkout, stop and report it.

**Then reproduce the vectors with your own code.** Do not import
`shared/src` or `shared/solidity` to do it: a copied bug would pass. Compare
against the JSON files only.

## Vikram

### Files

| May modify | Must not modify |
|---|---|
| `contracts/src/` | `shared/`, `circuits/`, `service/`, `app/`, `credit/`, `tests/` |
| `contracts/test/`, except `conformance/` | `contracts/test/conformance/` |
| `contracts/script/` (unsigned local templates) | `foundry.toml`, `package.json`, lockfile |
| `docs/protocol/`, except `credit/` | `docs/M00-*` |

### Preserve

| Interface | Your obligation |
|---|---|
| `OrderV1`, `OrderV1Lib` | Use the library. Do not re-declare the struct. |
| `OrderAddressV1` | Salt is the commitment. Publish the real init-code hash. |
| `IEligibilityVerifierV1` | Compare the returned selector |
| `IRootRegistryV1` | Implement in V02, with no grace after a removal |
| `ProtocolFeesV1` | Use for every fee |
| `ILoanOutcomeSourceV1`, `RepaymentRecordV1Lib` | Emit one event per terminal loan. Store count and head. |
| `ICreditEligibilityVerifierV1` | Wrap in `try/catch` with a gas cap |

### Reproduce independently

| File | What |
|---|---|
| `order-v1.json` | 6 encodings and commitments, 14 mutations, 22 on-chain rejections |
| `create2-v1.json` | 6 published EIP-1014 examples and 6 order addresses |
| `proof-inputs-v1.json` | 6 packings |
| `fees-v1.json` | 8 cases |
| `credit-v1.json` | 4 outcome digests and the history head after each |

### Dependencies

| Task | Needs | Ready |
|---|---|---|
| V00, V01 | This repository. A read-only BNB Chain RPC endpoint. | **Yes, after approval.** RPC endpoint is yours to arrange. |
| V02 | V01 result, ratified root-grace rule (decision 3) | After the decision |
| V03 | Frozen order V1 | After approval |
| V04, V05 | V03, ratified fees, proof rule for SELL (decisions 1, 2) | After the decisions |
| V06 | Real verifier, key hash, proof fixtures from Mahesh, due 3 January | **No** |
| V08, V09 | Lending go-ahead from V01, a source for `dueAt` | **No** |
| V10 | Akshay A06 | **No** |

Until V06, use a test verifier under `contracts/test/` only.

### Watch for

- USDT on BNB Chain has 18 decimals.
- Keep the order contract free of constructor arguments so the init-code hash is
  constant.
- Funds can arrive before deployment, after expiry, twice, or in excess.
- Record measured balance changes, not quoted amounts.
- `OrderV1Lib.validate` does not check the chain, factory, clock, approved token,
  policy or prior execution. The factory must.
- A pause must never block refunds.
- V01 must establish whether Lista enforces a due date. Without one, ON_TIME and
  LATE cannot be stated honestly, and private credit has no source data.

## Akshay

### Files

| May modify | Must not modify |
|---|---|
| `credit/src/`, `credit/test/`, `credit/experiments/` | `shared/`, `contracts/`, `circuits/`, `service/`, `app/`, `tests/` |
| `docs/protocol/credit/` | Root `package.json`, lockfile, `foundry.toml` |
| `docs/protocol/handoff/a*` | `docs/M00-*` |

Use a separate toolchain and lockfile inside `credit/`. Changes to the root
dependencies need Mahesh.

### Preserve

| Interface | Your obligation |
|---|---|
| `LoanOutcomeV1`, `RepaymentRecordV1`, `RepaymentSnapshotV1` | Digests and field order |
| Snapshot acceptance rules, section 8 | Every check, including the source head |
| Credit policy V1, section 9 | Exact integer comparison and the counter cap |
| `EligibilityResultV1`, `LoanTermsV1` | Digests and field order |
| `ICreditEligibilityVerifierV1` | Implement. Return the selector. Establish authenticity only. |

### Reproduce independently

| File | What |
|---|---|
| `credit-v1.json` | 6 type hashes, 4 records, head chain, snapshot, terms and result digests |
| `credit-v1.json` `thresholds` | 10 cases, including the 6 mandatory ones |
| `credit-v1.json` `principalThresholds` | 5 cases, including 6-decimal amounts against an 18-decimal token |

Compare decrypted FHE results with `tests/reference/credit-oracle.ts` in tests
only. **It is NOT an FHE implementation** and must never supply a result.

### Dependencies

| Task | Needs | Ready |
|---|---|---|
| A00, A01 | This repository, Zama documentation | **Yes, after approval** |
| A02 | A01, enrollment and consent rules, commitment derivation (decision 5) | After the decision |
| A03 | A02, frozen record V1 | After approval. Synthetic fixtures only. |
| A04, A05 | A01 shows real FHE arithmetic and decryption | **No** |
| A06 | A05, agreed attestation method (decision 6) | **No** |
| A07 | Vikram V09, a real `dueAt` | **No** |
| A08 | A06, A07, V10 | **No** |

### Watch for

- npm's `latest` tag for `@fhevm/solidity` was 0.13.4 on 28 December 2026 and has
  no BNB Chain configuration. The `next` tag, 0.14.9, lists chains 56 and 97.
  Confirm this yourself, pin an exact version, and record it.
- Documentation listing a chain does not show that it works. A01 needs a real
  encrypt, compute and decrypt transcript. Do not deploy or spend without
  Mahesh's approval.
- Local mock FHE is a development aid. Label it, and never present it as FHE.
- Multiplications by 5 and 4 stay within 32 bits at the 1,000,000 cap.
- Do not reveal counts, scores or history. The result is one bit.
- Read the last three points under "Privacy limits" in the
  [threat model](M00-THREAT-MODEL.md) before writing any privacy claim.

## Handoffs between you

| From | To | Artifact |
|---|---|---|
| Mahesh | Both | Approved M00 commit |
| Vikram V01 | Mahesh, Akshay | Go or no-go for trade and lending, and whether `dueAt` exists |
| Akshay A01 | Mahesh, Vikram | Host chain, versions, attestation method |
| Vikram V03 | Mahesh | Factory ABI and production init-code hash |
| Mahesh | Vikram V06 | Verifier, key hash, valid and invalid proofs |
| Vikram V09 | Akshay A07 | Deployed event source and finality rule |
| Akshay A06 | Vikram V10 | Attestation verifier and test results |

## Decisions Mahesh must make

Decisions 1 to 4 can change a frozen encoding or rule, so make them **when
approving M00**.

| # | Decision | Recommendation | Blocks |
|---|---|---|---|
| 1 | Accept 14 fields, and fees in the settlement currency. The earlier plan had 6 fields plus chain and factory, and the handbook requires sign-off to extend them. | Accept | V03 |
| 2 | Require an eligibility proof for SELL as well as BUY | Require both. The encoding is the same either way. | V04 |
| 3 | Root grace. The plan allows the previous root for one hour, which also gives a revoked holder an hour. | No grace after a removal, one hour otherwise. In-flight orders then need a new proof or a refund. | V02 |
| 4 | Trade fee 0.20%, loan fee 0.50%, rounding down | Accept, and name a fee recipient | V04, V08 |
| 5 | How `borrowerCommitment` is derived and tied to an address | Akshay proposes in A02. Opaque `bytes32` until then. | A03 |
| 6 | Zama decryption proof on chain, or a relay | Prefer the native proof. A relay adds a trusted signer and must be disclosed. | A06, V10 |
| 7 | Gas for a fresh recipient. The plan has the factory send BNB. | Decide before V04. It is not part of order V1. | V04 |
| 8 | Repository licence | Choose before any public release. GPL-3.0 circom tooling affects the choice. | Release |
| 9 | Who may run real trades. Tokenized stocks carry jurisdiction limits. | Get advice before any mainnet trade | V07 |
