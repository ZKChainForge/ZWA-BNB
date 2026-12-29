# M00-R2 team start

28 December 2026. For Vikram and Akshay. Where this document and the [M00-R1
handoff](M00-R1-TEAM-HANDOFF.md) disagree on **what may start**, this one applies. It also
replaces older status lines, such as those in the README.

This document and `AGENTS.md` are the same on `m00-r1-remediation`, `feat/trading-lending`
and `feat/fhe-credit`.

## Status

| Item | State |
|---|---|
| **Group A, trading** | **Not accepted.** The independent audit of M00-R2 is complete. Consolidated acceptance is **BLOCKED by A-01 and A-02**, which M00-R3 will address. |
| **Verified parts of Group A** | Order encodings, CREATE2 derivation, the six public signals, refund rules and registry interfaces. **They are not reopened.** Build on them, and change nothing in them without Mahesh's explicit approval. |
| **Group B, credit** | **Provisional.** Fields and encodings can still change. None of the [seven requirements](M00-GROUP-B-CREDIT.md#10-before-any-live-waiver) is met. |
| **Credit fee waivers** | **Disabled.** `LIVE_WAIVERS_ENABLED` is `false`. Do not change it. |
| **LIVE funding** | **Blocked** until durable enforcement and integration are accepted. |
| **This repository** | **Not production-ready.** No factory, verifier, eligibility circuit, FHE, wallet integration or deployment exists. Do not use it with real funds. |
| **Access** | Private, for work on this project only. No licence is granted. Do not fork it, publish it or share it further. See the [publication checklist](M00-R2-PUBLICATION-CHECKLIST.md). |

## Branches

**The implementation baseline is `fbcb74752530428e90a6be733980cc2d14fe4eb5`. It does not
move.** Name it in your reports. The branch heads do move.

| Branch | Contains | For |
|---|---|---|
| `feat/trading-lending` | The baseline, these rules, then Vikram's work | Vikram |
| `feat/fhe-credit` | The baseline, these rules, then Akshay's work | Akshay |
| `m00-r1-remediation` | The baseline, then documents only | Mahesh. Read only for everyone else. |
| `main` | `47ce5d0`, the version whose audit was **BLOCKED** | History. **Do not build on it.** GitHub shows it first. |

The M00-R2 reports are only on `m00-r1-remediation`. Read them without changing branch:

```sh
git show origin/m00-r1-remediation:docs/M00-R2-IMPLEMENTATION-REPORT.md
```

## Clone

You need Node 24.24.0, Foundry 1.7.1, circom 2.2.2 and Python 3.

Vikram:

```sh
git clone --recurse-submodules --branch feat/trading-lending https://github.com/Maheshsiddu29/ZWA-bnb.git
```

Akshay:

```sh
git clone --recurse-submodules --branch feat/fhe-credit https://github.com/Maheshsiddu29/ZWA-bnb.git
```

Then, both:

```sh
cd ZWA-bnb
git merge-base --is-ancestor fbcb74752530428e90a6be733980cc2d14fe4eb5 HEAD && echo "right base"
nvm use
npm ci
npm test           # every line must say PASS
```

If a check fails on a clean clone, stop and report it.

## Working on your branch

| Action | Rule |
|---|---|
| Commit locally, and push to your own branch | **Allowed.** No approval needed each time. |
| Open a pull request for review | **Allowed** |
| Merge into `main` | Only Mahesh approves it |
| Change a shared interface | Needs Mahesh's approval. Ask him, do not edit `shared/`. |
| Deploy, sign, broadcast, spend, or publish anything publicly | Needs Mahesh's explicit authorization each time |
| Push directly to `main` | **Prohibited** |
| Force push, or rewrite history | **Prohibited** |
| Create a tag | Needs Mahesh's approval |
| Change another owner's branch | **Prohibited** without the authorization of both that owner and Mahesh |

- Stay in the paths that `AGENTS.md` gives you, on your own branch too.
- Name the branch when you push: `git push origin feat/trading-lending` or
  `git push origin feat/fhe-credit`.
- Your branch contains the whole Group A candidate. Merging it into `main` would merge the
  candidate as well, so a pull request can be reviewed now but not merged before Group A
  is accepted.
- If M00-R3 changes something you use, Mahesh names a new commit and says how to move to
  it.

**Branch ownership is procedural.** GitHub offers branch protection for a private
repository only on a paid plan. On 28 December 2026 it refused the request for this one.
Nothing technical stops a push to the wrong branch, so check before you push.

## What may start now

**This is permission to develop. It is not acceptance of Group A, and not permission to
deploy.**

| Owner | Task | Do | Deliver |
|---|---|---|---|
| Vikram | V00 | Set up, run `npm test`, and reproduce the Group A vectors with your own code from the JSON files only | Commit, versions and results in `docs/protocol/handoff/` |
| Vikram | V01 | Market feasibility, with read-only RPC calls and local fork tests. Answer the [V01 questions](M00-R1-TEAM-HANDOFF.md#vikram). | Go or no-go for trading and for lending, the maturity answer, and the transfer restrictions of each asset |
| Vikram | V02 | The root registry, in `contracts/src/`. Implement `IRootRegistryAdminV1` unchanged and extend `RootRegistryConformance`. Until Mahesh decides who may end a pause, [assume that the guardian cannot](M00-GROUP-A-TRADING.md#12-approved-parameters). Do not fix the token list before V01 reports. | Contract, tests and a report. Local only. |
| Akshay | A00 | Set up, run `npm test`, and reproduce the Group B vectors with your own code from the JSON files only. They are provisional. | Commit, versions and results in `docs/protocol/handoff/` |
| Akshay | A01 | Zama feasibility in `credit/`, with its own lockfile. Answer the [six A01 questions](M00-R1-TEAM-HANDOFF.md#akshay). | Exact package versions, host chain and attestation method |

Mahesh develops the M01 eligibility circuit and the M00-R3 remediation on separate
branches. M00-R3 starts only when Mahesh authorizes it separately.

A01 is complete only with a real encrypt, compute and decrypt transcript. If that needs a
deployment, a signature, a testnet transaction or a paid service, **stop and ask Mahesh
first**. Label anything that ran on a local mock as a mock.

## What may not start

| Task | Waits for |
|---|---|
| V03 | Its acceptance gate for Group A, and a decision on who may end a pause |
| V04, V05, V06 | V03. V04 also needs the treasury address, and V06 the M01 verifier. |
| V08, V09, V10 | V01, and Group B leaving provisional status. V10 also needs A06. |
| A02 implementation | A01, and Mahesh's go-ahead |
| A03 to A08 | Their dependencies in the [M00-R1 handoff](M00-R1-TEAM-HANDOFF.md#akshay) |

Each later task also waits for its own acceptance gate. Credit fee waivers stay disabled,
and LIVE funding stays blocked, throughout.

## Open question: the auditor's files

**Unresolved.** `docs/evidence/m00-audit/` holds the auditor's report, scripts and logs.
The repository records no permission and no licence to distribute them. The maintained
vector checker and 26 of the mutations also started as the auditor's work.

- These files are on `m00-r1-remediation` and both `feat/` branches, so everyone with
  access to this repository already receives them. They are not on `main`.
- Mahesh must ask the auditor whether sharing them with the team is allowed, and
  separately whether they may ever be published. Record the answer here.
- **Until the permission to publish is resolved, do not give them to anyone outside this
  repository.**
- Do not edit, move or delete them. They are the audit record, and a test compares their
  checksums.

The [publication checklist](M00-R2-PUBLICATION-CHECKLIST.md#4-archived-audit-evidence)
has the details.
