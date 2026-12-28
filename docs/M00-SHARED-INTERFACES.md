# Shared interfaces

This document and the three it links to are normative. If code disagrees with
them, stop and ask Mahesh. The vectors in `shared/vectors/` are the executable
form of the same rules.

| Group | Covers | Status | Document |
|---|---|---|---|
| **A, trading** | Order schema, commitment, CREATE2 address, proof inputs, root registry, fees, trading and refund rules, funding request, **funding gate**, API authorization | **Freeze candidate.** Approved with conditions by the M00-R1 re-audit. M00-R2 addresses them. Not frozen until Mahesh approves a commit. | [Group A](M00-GROUP-A-TRADING.md) |
| **B, credit** | Borrower commitment, loan terms and outcomes, repayment record and snapshot, encrypted-input authentication, eligibility result | **Provisional.** May change when V01 and A01 report. Live waivers are disabled. | [Group B](M00-GROUP-B-CREDIT.md) |
| M01 | What the eligibility circuit must prove | Specification only. No circuit exists. | [M01 statement](M01-ELIGIBILITY-STATEMENT.md) |

`shared/interface-groups.json` lists every shared file, its group and its
SHA-256. `npm run groups:check` fails when a file changes without its hash.
Group A imports nothing from Group B, so either can be approved alone. A test
enforces both.

Credit version 1 was withdrawn before anyone used it. `credit-v1.json` stays in
the repository, unchanged, as a record.

## Conventions

| Topic | Rule |
|---|---|
| Hash | Keccak-256 of `abi.encode(TYPEHASH, fields...)`. Every field is static, so each occupies one 32-byte word. |
| Type hash | `keccak256` of the EIP-712 type string. Each digest equals EIP-712 `hashStruct`. No domain or prefix is applied unless the text says so. |
| Integers in JSON | Canonical decimal strings: no sign, leading zero, exponent, whitespace or JSON number |
| Addresses in JSON | Lowercase hex. Mixed case is accepted only with a valid EIP-55 checksum and is normalized to lowercase. The zero address is invalid. |
| Amounts | Atomic units of the named token, at most `2^128 - 1` |
| Time | Unix seconds, `uint64` |
| Rounding | Integer division, rounded down |
| Unknown or missing keys | Rejected |
| Signatures | secp256k1, 65 bytes `r || s || v`, low `s`, `v` 27 or 28 |

Token decimals are never assumed. **USDT on BNB Smart Chain has 18 decimals, not
6.** This was read from the contract on chain 56.

## HTTP API

Code: `shared/src/api/schemas.ts`. Status: draft. It follows both groups.

| Method and path | Purpose | Caller |
|---|---|---|
| `GET /markets` | Markets and availability | Public |
| `POST /orders` | Create an order | Order owner |
| `GET /orders/:id` | Order state | Order owner |
| `POST /orders/:id/proof` | First or replacement eligibility proof | Order owner |
| `POST /credentials` | Issue a demo credential | Any signer |
| `GET /credentials/leaves` | The complete leaf list, never a single path | Public |
| `POST /loans/quote` | Loan quote | Public |
| `POST /loans` | Borrow | Borrower |
| `POST /loans/:id/repay` | Partial or full repayment | Borrower |
| `POST /loans/:id/release` | Release collateral | Borrower |
| `POST /lender/supply` | Lender supply | Lender |
| `POST /lender/withdraw` | Lender withdrawal | Lender |
| `POST /credit/consent` | Grant or withdraw consent to the credit check | Borrower |
| `POST /credit/eligibility` | Request a credit check | Borrower |
| `GET /credit/eligibility/:id` | Status of the check | Borrower |

Group A defines how a caller proves who they are. A caller who is not the owner
of an order, loan or check gets the same 404 as for one that does not exist.

The server returns a leaf list and not a path, because a request for one path
would reveal which credential is in use. Lending routes return unsigned calls for
the user's own wallet. The service never holds a user key.

**Availability.** A market is `OPEN`, `PAUSED` or `UNVERIFIED`. Ordinary
borrowing can be off for a market reason only: `MARKET_PAUSED`,
`MARKET_CAP_REACHED` or `MARKET_UNVERIFIED`. A failed credit check is never a
reason.

**Modes.** Every body carries `mode`, `canFund` and `canExecute`.

- `FIXTURE`: both flags are `false`, the notice text is required, and
  `predictedOrderAddress`, `funding`, `execution`, `refund` and `receipt` are
  null. A fixture that names a transaction does not validate.
- `LIVE`: `orderContradictions` rejects a body that disagrees with itself, such
  as COMPLETED without a receipt, or funding shown for a rejected proof.
  `canFund` is true only in an order response that shows a payment instruction, and
  `liveOrderResponse` shows one only with an authorization from the [funding
  gate](M00-GROUP-A-TRADING.md#11-funding-gate). It is `false` in every other
  response. `AWAITING_PAYMENT` with `funding: null` means that the order waits and
  the gate refuses for now.
- No LIVE response can report a fee waiver while [Group B, section
  10](M00-GROUP-B-CREDIT.md#10-before-any-live-waiver) is open.

**Before a service may run live**, `assertLiveConfig` must pass. It refuses
placeholder addresses, the test init code, an RPC endpoint on another chain, a
factory with other init code, unapproved fees, a missing, shared or unexpected
treasury, and any credit waiver.

**Before any deployment**, `npm run check:deployment` must pass. It refuses to
continue without a treasury address. It reads only the environment, and it does not
prove that anybody controls the address: that needs a test payment, with approval.

## Changing an interface

1. Propose the change to Mahesh with the reason.
2. All three owners agree.
3. Give it a new type name (`...V2`), new vectors and new conformance tests. A
   changed encoding never keeps its old name.
4. Update `shared/interface-groups.json` in the same commit.
5. Keep an old version unchanged for as long as anything that uses it can hold
   funds.

Group B may change without a new version while it is provisional and nobody has
built on it. Say so in the commit.
