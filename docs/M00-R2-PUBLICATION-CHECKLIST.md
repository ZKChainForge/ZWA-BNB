# Publication checklist

State on 28 December 2026, read from the files in this repository. **Nothing was
published, relicensed or rewritten.** This is a list of facts and open decisions, not
legal advice.

**Recommendation: not ready to publish.** Items 1 to 4 need a decision by Mahesh first.

| # | Open item | Who decides | Blocks publication |
|---|---|---|---|
| 1 | Root licence | Mahesh, with the agreement of Vikram and Akshay for their own work | **Yes** |
| 2 | circomlib is GPL-3.0, and the circuit includes it | Mahesh, with item 1 | **Yes** |
| 3 | Audit evidence: publish, or keep internal | Mahesh, and the auditor for their own files | **Yes** |
| 4 | Names of team members in the documents | Each person named | **Yes** |
| 5 | Notices for third-party code | Mechanical, after item 1 | If a bundle or `node_modules` is ever distributed |
| 6 | Unrevised statements: status, limits, security contact | Mahesh | No |

## 1. Root licence: owner selection required

There is no `LICENSE` file. Every `package.json` says `UNLICENSED`, and so does the
SPDX line in all 26 maintained Solidity files. The two circom files have no SPDX line. Without a
licence, others may read a public repository but not use it.

- [ ] Choose a licence for the code, and say whether the documents and vectors use the
      same one.
- [ ] Confirm who holds the rights. Three people contribute.
- [ ] Then, in one commit: add `LICENSE`, set `license` in the three `package.json`
      files, replace the SPDX lines, and add them to the two circom files.
- [ ] That commit changes the bytes of the pinned Solidity files, so run
      `npm run groups` in it and state that only SPDX lines changed. **Decide before
      the freeze if possible.** The bytecode does not change: `foundry.toml` appends no
      metadata hash.

## 2. Third-party code

Read from the installed packages and the pinned submodule.

| Component | Version | Licence | Used for | In this repository |
|---|---|---|---|---|
| circomlib | 2.0.5 | **GPL-3.0**, from its `package.json`. The npm package contains no licence file. | `Num2Bits` in the circuit | No. Installed by npm. |
| forge-std | 1.18.0 | MIT or Apache-2.0. Both files present. | Solidity tests | Submodule reference only |
| zod | 4.6.7 | MIT | API validation | No |
| @noble/curves | 2.5.2 | MIT | Signatures | No |
| @noble/hashes | 2.5.1 | MIT | Keccak | No |
| typescript | 5.9.3 | Apache-2.0, with a third-party notice file | Type check | No |
| @types/node, undici-types | 24.10.1, 7.16.0 | MIT | Type check | No |

- [ ] **circomlib.** `circuits/interface/order_public_inputs_v1.circom` includes
      `circomlib/circuits/bitify.circom`. A compiled circuit contains circomlib code.
      Decide whether the circuits, and what is generated from them, are published under
      a licence compatible with GPL-3.0, or whether the range check is written without
      circomlib. M01 depends on the same choice.
- [ ] **M01 tools.** Check the licence of snarkjs and of the Solidity verifier it
      generates before that verifier enters `contracts/`. Not checked here: neither is
      in this repository.
- [ ] **Zama packages.** Check before A01 adds any. Not checked here.
- [ ] If a bundle is ever distributed, ship the MIT and Apache notices with it.
- [ ] Trademarks: names of companies, tokens and protocols appear as references only.
      Do not suggest endorsement.

circom, Foundry, Node and Python are tools that a developer installs. They are not
part of this repository.

## 3. Original ZWA components

Written for this repository and, as the README states, not copied from the original ZWA
Protocol. The design of the eligibility statement follows it. The history of this
repository cannot prove where code came from, so the authors must confirm it.

| Component | Path | Reusable by others | Note |
|---|---|---|---|
| Order schema, commitment, order address | `shared/src/order.ts`, `create2.ts`, `OrderV1.sol` | Yes | Freeze candidate |
| Public-input packing | `shared/src/proof-inputs.ts`, `EligibilityInputsV1.sol` | Yes | Freeze candidate |
| Range check for those inputs | `circuits/interface/` | After item 2 | Verifies no eligibility |
| Order, refund and fee rules | `order-policy.ts`, `fees.ts`, `OrderPolicyV1.sol`, `ProtocolFeesV1.sol` | Yes | |
| Funding gate | `funding-gate.ts`, `api/live-order.ts` | Yes | Tested with synthetic chain state |
| Root registry interface and suite | `IRootRegistryV1.sol`, `contracts/test/conformance/` | Yes | The `reference/` contracts are test models. Say so. |
| Bounded verifier call | `CreditVerifierCallV2.sol` | Yes | Provisional group |
| Credit records and attestation | `shared/src/credit/`, `*V2.sol` | Not yet | Provisional. **Contains no FHE.** |
| Test vectors, independent checker | `shared/vectors/`, `scripts/verify-vectors-*` | Yes | The checker started as the auditor's script. **Ask the auditor.** |
| Mutation runner | `scripts/mutation/` | Yes | 26 of its mutations come from the auditor |

- [ ] Each author confirms that their part is their own work.
- [ ] The auditor agrees to the reuse of the checker and the mutations, or both are
      replaced.

## 4. Archived audit evidence

`docs/evidence/m00-audit/` holds the auditor's report, probes and logs, with checksums.
It stays exactly as it is. A test compares the checksums on every run.

- [ ] Ask the auditor whether their report and scripts may be published. The repository
      records no permission and no licence for them.
- [ ] Four of the files contain temporary paths of the machine they ran on
      (`/private/tmp/...`): `AUDIT-REPORT.md`, `adv.mts`, `adv/foundry.toml` and
      `server-trace-crash.log`. They show a numeric user id and a session name, no
      person. **Do not clean them in place.** That would break the evidence.
- [ ] The report describes defects of commit `47ce5d0` in detail. They are fixed in
      M00-R1, and nothing was ever deployed.
- [ ] If the evidence stays internal, publish a new repository from an export without
      `docs/evidence/`, and keep this one private as the record. The tests that read
      the evidence then need to change in the export only.

## 5. Paths, names and personal information

| Checked | Result |
|---|---|
| Machine paths outside the audit evidence | None |
| Home directory names, in any commit | None |
| Email addresses in files | None |
| Author and committer addresses in every commit | GitHub no-reply addresses only |
| Secrets in the current files | `npm run check:secrets` finds nothing |
| Secrets in old commits | Nothing found. The current scanner was run on each of the seven commits up to `d28206a`. |
| First names of three team members | In about 30 files, among them `AGENTS.md` and the ownership tables |
| Account name | In the repository URL, the README and `git log` |

- [ ] Vikram and Akshay agree to be named, or the ownership tables use roles.
- [ ] Review again right before publication. New commits can add new data.
- [ ] Repeat the scan of every commit. `npm run check:secrets` reads the current files
      only. It is a coarse net, so use a dedicated scanner as well.

## 6. Before the switch to public

- [ ] A fresh clone passes `git submodule update --init`, `npm ci` and `npm test`.
- [ ] The README says what does not exist: no factory, verifier, eligibility circuit,
      FHE, wallet integration or deployment.
- [ ] No text calls the plaintext credit oracle FHE, the repayment history private or
      the range check an eligibility proof.
- [ ] A way to report a security problem, for example `SECURITY.md`.
- [ ] No treasury, factory or key is named before it is real.
- [ ] Making the repository public also publishes its whole history. It cannot be
      undone, because copies remain. Mahesh does it, not an agent.
