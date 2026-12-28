# ZWA Protocol on BNB Chain

Buy tokenized stocks and gold on BNB Chain with shielded ZEC, prove investor
eligibility in zero knowledge, borrow against the holding, and prove a good
repayment record to waive ZWA's fee.

**Status: M00-R2. Group A is a freeze candidate, waiting for Mahesh's approval.
Group B is provisional, and live fee waivers are disabled.** This repository contains
shared interfaces, test vectors, tests, test models and a synthetic fixture API. It
does not contain an order factory, a verifier, an eligibility circuit, an FHE
implementation, a wallet integration or a deployment. Nothing here can move funds.

## Run it

Requires Node 24 (`.nvmrc`), Foundry 1.7.1, circom 2.2.2 and Python 3.

```sh
git submodule update --init
npm ci
npm test              # every check, in parallel
npm run test:mutations  # breaks the code in 281 ways; a test must notice each one
npm run check:deployment  # refuses to go on without a treasury address
npm run fixture-api   # synthetic API on http://127.0.0.1:8787
```

## Layout

| Path | Owner | Contents |
|---|---|---|
| `shared/` | Mahesh | Canonical types, Solidity interfaces, API schemas, vectors |
| `circuits/` | Mahesh | Public-input layout now; eligibility circuit from M01 |
| `service/` | Mahesh | Fixture API now; order service later |
| `app/` | Mahesh | Next.js frontend, not started |
| `contracts/` | Vikram | Trading, settlement, refund and lending contracts |
| `credit/` | Akshay | Zama FHE credit computation |
| `tests/` | Mahesh | TypeScript, circuit and repository-rule tests |

## Documents

Normative:

- [Shared interfaces](docs/M00-SHARED-INTERFACES.md): conventions, API, how to change them
- [Group A, trading](docs/M00-GROUP-A-TRADING.md): freeze candidate
- [Group B, credit](docs/M00-GROUP-B-CREDIT.md): provisional
- [M01 eligibility statement](docs/M01-ELIGIBILITY-STATEMENT.md): what the circuit must prove

Current state:

- [Publication checklist](docs/M00-R2-PUBLICATION-CHECKLIST.md)
- [Team handoff](docs/M00-R1-TEAM-HANDOFF.md): from M00-R1, still valid
- [Architecture](docs/M00-ARCHITECTURE.md)
- [Threat model](docs/M00-THREAT-MODEL.md)

History: M00-R1 [remediation](docs/M00-R1-AUDIT-REMEDIATION.md),
[implementation](docs/M00-R1-IMPLEMENTATION-REPORT.md) and
[test report](docs/M00-R1-TEST-REPORT.md),
[M00 implementation report](docs/M00-IMPLEMENTATION-REPORT.md),
[M00 test report](docs/M00-TEST-REPORT.md), [M00 handoff](docs/M00-TEAM-HANDOFF.md),
[audit evidence](docs/evidence/m00-audit/README.md).

## Prior work

The original [ZWA Protocol](https://github.com/Maheshsiddu29/ZWA-Protocol) was
built for the Colosseum hackathon on Zcash. No code from it has been copied
here. The design of the eligibility statement follows it, as described in the
implementation report.

No licence has been selected for this repository yet. Until then, nobody else may use
it. See the [publication checklist](docs/M00-R2-PUBLICATION-CHECKLIST.md).
