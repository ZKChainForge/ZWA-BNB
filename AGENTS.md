# Working rules

## Ownership

| Owner | May edit |
|---|---|
| Mahesh | `shared/`, `circuits/`, `service/`, `app/`, `tests/`, `scripts/`, `docs/M*`, `contracts/test/conformance/`, root configuration including `foundry.toml` |
| Vikram | `contracts/src/`, `contracts/test/` except `conformance/`, `contracts/script/`, `docs/protocol/` except `credit/`, `docs/protocol/handoff/v*` |
| Akshay | `credit/`, `docs/protocol/credit/`, `docs/protocol/handoff/a*` |

Do not edit another owner's files. Ask for the change instead.

## Shared interfaces

- `docs/M00-SHARED-INTERFACES.md` is normative. TypeScript, Solidity and
  circuits must agree with it and with `shared/vectors/`.
- V1 encodings are frozen once Mahesh approves M00. A change to a field, its
  order, type, range or meaning needs a V2 name, new vectors and agreement from
  all three owners. Never edit a vector to make a test pass.
- Do not modify `contracts/test/conformance/`. If it fails, the code is wrong or
  the interface needs a version bump.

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
- Do not add co-author or attribution lines to commits.

## Before committing

Run `npm test`. Every line must say PASS.
