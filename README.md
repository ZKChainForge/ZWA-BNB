# ZWA Protocol on BNB Chain

Buy tokenized stocks and gold on BNB Chain with shielded ZEC, prove investor
eligibility in zero knowledge, borrow against the holding, and prove a good
repayment record to waive ZWA's fee.

**Status: milestone M00.** This repository contains shared interfaces, test
vectors, tests and a synthetic fixture API. It does not contain an order
factory, a verifier, an eligibility circuit, an FHE implementation, a wallet
integration or a deployment. Nothing here can move funds.

## Run it

Requires Node 24 (`.nvmrc`), Foundry 1.7.1 and circom 2.2.2.

```sh
git submodule update --init
npm ci
npm test              # every check, in parallel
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

- [Architecture](docs/M00-ARCHITECTURE.md)
- [Shared interfaces](docs/M00-SHARED-INTERFACES.md) (normative)
- [Threat model](docs/M00-THREAT-MODEL.md)
- [Team handoff](docs/M00-TEAM-HANDOFF.md)
- [Test report](docs/M00-TEST-REPORT.md)
- [Implementation report](docs/M00-IMPLEMENTATION-REPORT.md)

## Prior work

The original [ZWA Protocol](https://github.com/Maheshsiddu29/ZWA-Protocol) was
built for the Colosseum hackathon on Zcash. No code from it has been copied
here. The design of the eligibility statement follows it, as described in the
implementation report.

No licence has been selected for this repository yet.
