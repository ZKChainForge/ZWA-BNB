# Working rules

## Ownership

| Owner | May edit |
|---|---|
| Mahesh | `shared/`, `circuits/`, `service/`, `app/`, `tests/`, `scripts/`, `docs/M*`, `contracts/test/conformance/`, root configuration including `foundry.toml` |
| Vikram | `contracts/src/`, `contracts/test/` except `conformance/`, `contracts/script/`, `docs/protocol/` except `credit/`, `docs/protocol/handoff/v*` |
| Akshay | `credit/`, `docs/protocol/credit/`, `docs/protocol/handoff/a*` |

Do not edit another owner's files. Ask for the change instead.

## Shared interfaces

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
- Never edit `docs/evidence/`. It is the record of an audit.

## Needs Mahesh's explicit approval every time

- Any push, merge, pull request, tag or other remote Git change.
- Any deployment, signature, broadcast, funded transaction or paid service.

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
