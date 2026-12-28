# M00 test report

> **Historical.** This document describes commit `b22dfad`, before the audit, which found 14 gaps in these
> tests. For current results read the [M00-R1 test report](M00-R1-TEST-REPORT.md).

Date: 28 December 2026. Code commit:
`b22dfad6a186c005f6ce26301c17ec0bf1a228d8`. Machine: macOS on Darwin 25.2.0,
Node 24.24.0, npm 11.21.3, Foundry 1.7.1, Solidity 0.8.39, circom 2.2.2.

All results are **local**. No fork, testnet or mainnet transaction was made.

## Results

`npm test` runs eight checks at once. It passed in the working tree and again in
a fresh clone after `git submodule update --init` and `npm ci`.

| Check | Command | Result |
|---|---|---|
| Type check | `npm run typecheck` | Pass |
| Vectors match the generator | `npm run vectors:check` | Pass, 5 files |
| TypeScript tests | `npm run test:ts` | **190 passed, 0 failed, 0 skipped** |
| Circuit witness tests | `npm run test:circuits` | **13 passed, 0 failed, 0 skipped** |
| Solidity tests | `npm run test:solidity` | **24 passed, 0 failed, 0 skipped** |
| Solidity format | `forge fmt --check contracts/src contracts/test shared/solidity` | Pass |
| `cast` cross-check | `npm run test:cast` | **48 digests matched, 0 failed** |
| Secret scan | `npm run check:secrets` | Nothing found |

Three of the Solidity tests are fuzz tests with 512 runs each and a fixed seed.

`npm audit` reported 0 vulnerabilities.

## Coverage against the M00 list

| Required | Where |
|---|---|
| Deterministic order hashing | `tests/order.test.ts`, Solidity, `cast` |
| Cross-language encoding | Same vectors in TypeScript, Solidity, circom and `cast` |
| Mutation of every order field | 14 of 14 fields, TypeScript, Solidity and `cast` |
| CREATE2 prediction | 6 EIP-1014 examples. 5 real CREATE2 deployments in a local EVM. |
| Invalid addresses | `tests/order.test.ts`, Solidity |
| Invalid amounts and overflow | 25 invalid orders. 22 also rejected in Solidity. The other 3 do not fit the ABI types. |
| Duplicate nonces | `tests/order.test.ts`, `tests/fixture-api.test.ts` |
| Cross-chain domain separation | `tests/order.test.ts`, Solidity |
| Public-input packing | TypeScript, Solidity and real circom witnesses |
| Credit threshold boundaries | All totals up to 300, plus 1,000,000 |
| Insufficient history | `tests/credit.test.ts` |
| Invalid terminal outcomes | TypeScript and Solidity |
| Fee calculations | 8 vectors, and a fuzz test |
| Fixture API restrictions | `tests/fixture-api.test.ts`, all 14 routes and 11 states |

## Mandatory credit cases

Computed by the plaintext oracle. **This is NOT an FHE implementation.**

| Case | Expected | Result |
|---|---|---|
| 2/2 on time | Insufficient history | Pass |
| 3/3 on time | Eligible | Pass |
| 3/4 on time | Ineligible | Pass |
| 4/5 on time | Eligible | Pass |
| 79/100 on time | Ineligible | Pass |
| 80/100 on time | Eligible | Pass |

## Do the tests catch mistakes?

I made 25 deliberate changes, one at a time, in throwaway copies. The relevant
suite failed for **25 of 25**. Unmodified control copies passed. The script is
not in the repository. Any of these can be repeated by hand:

- **Order:** swap recipient and refund words, expiry off by one, integer range
  off by one, allow nonce reuse, skip the chain check, wrong CREATE2 prefix, swap
  commitment limbs.
- **Credit:** strict instead of inclusive threshold, minimum of two loans, assume
  6 decimals, skip the source-head check, accept any issuer, skip authenticity,
  allow nonce replay, accept a stale history head.
- **Service:** treat 1Click success as funded, fixture claims a verified proof.
- **Solidity:** reorder struct fields, drop the amount limit, truncate a limb,
  change the loan fee.
- **Circuit:** leave a limb unconstrained, swap two public signals.
- **Tooling:** alter a vector digest, commit a private key.

One defect was found while reviewing the code after the first full pass: a 1Click
`FAILED` status had no transition from `AWAITING_PAYMENT`. A test was added,
seen to fail, and then passed after the fix.

## Other checks

| Check | Result |
|---|---|
| Fixture server over HTTP | Listens on 127.0.0.1 only. Oversized body returns 413, unsupported method 405. Refuses to start with `NODE_ENV=production`. |
| Starter archive's own tests | 54 of 54 passed |
| Starter Solidity, compiled in a scratch project | One check reproduces its published hash and signals |
| Original ZWA tests, `tests/adversarial/*.test.js` | 15 of 15 passed. Repository status unchanged. |
| Original ZWA eligibility circuit | Compiles. 2 public inputs, 6,664 non-linear constraints. |
| BNB Chain read-only calls | USDT and NVDAB report 18 decimals on chain 56. `MCOPY`, `TSTORE` and `TLOAD` execute on 56 and 97. |

## Not tested

- Any proof. No eligibility circuit, proving key or verifier exists.
- Any FHE. Nothing from Zama was installed or run.
- Any order factory, refund, trade or loan contract. None exists.
- Any 1Click quote, Noir Wallet connection or wallet signature.
- Any deployment, including Amplify.
- Original ZWA Rust tests and Groth16 round trips.
- Linux and Windows. The checks have run only on one macOS machine.
