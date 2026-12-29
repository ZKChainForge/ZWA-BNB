# Working rules

## Ownership

- **Mahesh** owns the architecture, the shared interfaces, integration and release
  acceptance.
- **Vikram** owns the branch `feat/trading-lending`.
- **Akshay** owns the branch `feat/fhe-credit`.

| Owner | May edit |
|---|---|
| Mahesh | `shared/`, `circuits/`, `service/`, `app/`, `tests/`, `scripts/`, `docs/M*`, `contracts/test/conformance/`, root configuration including `foundry.toml` |
| Vikram | `contracts/src/`, `contracts/test/` except `conformance/`, `contracts/script/`, `docs/protocol/` except `credit/`, `docs/protocol/handoff/v*` |
| Akshay | `credit/`, `docs/protocol/credit/`, `docs/protocol/handoff/a*` |

Do not edit another owner's files. Ask for the change instead.

## Branches and pull requests

Vikram and Akshay may, without asking each time:

- commit locally, and push to their own assigned branch;
- open a pull request for review.

Only Mahesh approves a merge into `main`. An open pull request is a request for review,
not permission to merge.

Prohibited:

- A direct push to `main`.
- A force push, or any rewrite of history.
- A change to another owner's branch, by push or merge, without that owner's and Mahesh's
  authorization.

**These rules are procedural.** GitHub offers no branch protection for this private
repository on its current plan, so it will not stop a push that breaks them. Check the
branch name before every push.

## Milestone gates

**This is permission to develop. It is not acceptance of Group A, and not permission to
deploy.** The implementation baseline is `fbcb74752530428e90a6be733980cc2d14fe4eb5` and
does not move.

- The independent audit of M00-R2 is complete. **Consolidated acceptance of Group A is
  BLOCKED by A-01 and A-02**, which M00-R3 will address.
- Verified, and not to be reopened: order encodings, CREATE2 derivation, the six public
  signals, refund rules and registry interfaces. Do not change them without Mahesh's
  explicit approval.

| Owner | May develop now | Gated |
|---|---|---|
| Mahesh | M01 eligibility circuit and M00-R3 remediation, on separate branches. M00-R3 starts only when Mahesh authorizes it separately. | Order service |
| Vikram | V00, V01, V02 registry | V03 and later trading and lending work, each by its own acceptance gate |
| Akshay | A00, A01 | A02 implementation and everything after it |

- Group B is provisional, and credit fee waivers stay disabled.
- **LIVE funding is blocked** until durable enforcement and integration are accepted.

## Shared interfaces

- Any change to a shared interface needs Mahesh's approval, whatever its group or status.
- `docs/M00-SHARED-INTERFACES.md`, and the Group A, Group B and M01 documents it
  links to, are normative. TypeScript, Solidity and circuits must agree with them
  and with `shared/vectors/`.
- **Group A (trading)** freezes when Mahesh approves it. From then on a change to a
  field, its order, type, range or meaning needs a new version name, new vectors
  and agreement from all three owners.
- **Group B (credit) is provisional** until V01 and A01 report. Do not deploy
  anything that depends on it, and do not enable a waiver.
- `shared/interface-groups.json` pins every shared file by hash. Update it in the
  same commit as the change, and say why. Never edit a vector to make a test pass.
- Do not modify `contracts/test/conformance/`. If it fails, the code is wrong or
  the interface needs a version bump. The contracts in its `reference/` folder are
  test models. Do not deploy or copy them.
- Never edit `docs/evidence/`. It is the record of an audit. Do not give it to anyone
  outside this repository until the permission to publish it is resolved.

## Needs Mahesh's explicit approval every time

- Any merge into `main`, any tag, and any push or other remote Git change that
  [Branches and pull requests](#branches-and-pull-requests) does not allow.
- Any deployment, signature, broadcast, funded transaction, paid service or other
  spending.
- Any public publication: of this repository, a part of it, its documents or its results.

## Always

- Report exact commands and results. A command that was not run is NOT RUN.
- Label synthetic, local, fork, testnet and mainnet evidence as what it is.
- Keep mocks under a test directory. `tests/boundaries.test.ts` enforces this.
- Never present the plaintext credit oracle as FHE, a fixture as a transaction,
  or a public-input check as proof verification.
- Never commit keys, seed phrases, credentials, repayment histories or ZK setup
  files.
- Fail closed: missing or invalid evidence means no trade authorization and no
  fee waiver. It must never block a refund or ordinary borrowing.
- `authorizeFunding` is the only rule that allows a payment instruction. Never build
  one, or set `canFund`, anywhere else.
- Never add a condition or a parameter to the refund rule.
- Call a credit verifier only through `CreditVerifierCallV2`, never `try/catch`.
- Never build a way around an asset issuer's restriction, or reactivate a retired
  root.
- Do not add co-author or attribution lines to commits.

## Before committing

Run `npm test`. Every line must say PASS. After changing a rule or its tests, also
run `npm run test:mutations`. Every mutation must be BEHAVIORAL, or EQUIVALENT with a
reason. A mutant that does not compile, or a broken tool, is not a detection.
