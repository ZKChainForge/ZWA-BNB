# M00 implementation report

> **Historical.** This document describes commit `b22dfad`, before the audit. For the current state read the
> [M00-R1 implementation report](M00-R1-IMPLEMENTATION-REPORT.md).

Date: 28 December 2026. Code commit:
`b22dfad6a186c005f6ce26301c17ec0bf1a228d8` on local branch `main`. These documents
are in the commit after it. No remote is configured and nothing was pushed.

## Delivered

| Area | Files |
|---|---|
| Order, address, proof inputs, fees, states | `shared/src/*.ts`, `shared/solidity/*.sol` |
| Repayment records and credit eligibility | `shared/src/credit/`, `shared/solidity/` |
| API schemas | `shared/src/api/schemas.ts` |
| Vectors | `shared/vectors/*.json`, `scripts/generate-vectors.ts` |
| Public-input layout | `circuits/interface/` |
| Fixture API | `service/src/` |
| Tests | `tests/`, `contracts/test/conformance/` |
| Tooling | `scripts/` |
| Rules and documents | `AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/` |

Not built, by instruction: order factory, verifier, eligibility circuit, FHE,
wallet or 1Click integration, frontend, database, deployment.

## Starter archive

`ZWA_BNB_M00_Development_Starter.zip`, SHA-256
`3909d9abd51dd19db6adadf2dbdbdfe2416946dd0f29c530ccb9d4d42409ea36`, was treated as
a candidate.

**Kept:** its order type string and field names. An independent implementation
reproduces its published type hash, order hash and address.

**Not copied:** its code. These points differ:

| Starter | Here | Why |
|---|---|---|
| 100 USDT threshold assumes 6 decimals | Uses configured token decimals | BSC USDT has 18. The starter's threshold would be too low by a factor of 10^12. |
| `ON_TIME` is 0 | `ON_TIME` is 1, 0 is invalid | Uninitialized storage would read as a good loan |
| Fee always in `tokenIn` | Fee in the settlement currency | ZWA would collect stock tokens on a SELL |
| Amounts up to 2^256 | Up to 2^128 - 1 | Fee arithmetic cannot overflow |
| Verifier returns `bool` | Returns a selector, with typed errors | A silent fallback cannot pass |
| Caller passes signals | Adapter derives them from the order | Inconsistent signals are impossible |
| Records lack a due date and token | Both included | ON_TIME cannot be checked otherwise |

## Reusable ZWA components

Source: [ZWA-Protocol](https://github.com/Maheshsiddu29/ZWA-Protocol) at `43a62e4`.
Inspected read-only. **No code was copied.**

| Component | Verdict for BNB |
|---|---|
| `circuits/shared/zk-origin/` Poseidon, Merkle, comparators | **Reuse in M01.** MIT, with its notice. |
| `circuits/eligibility/` V1 circuit | **Adapt, do not copy as is** |
| Credential leaf bound to a receiver | Reuse the design with EVM addresses |
| Signed root envelopes | Reuse the design for issuer roots |
| 128-bit digest limbs from checkout | Same method used here |
| Adversarial tests | Port the cases to the new circuit |
| Zcash settlement, exchange and lineage | Not applicable |

The eligibility circuit cannot be used unchanged:

- `policyRoot` is a private input and must be public.
- It is bound to the Zcash trade commitment, not to a BNB order.
- It identifies recipients by 43-byte Orchard receivers.
- Amounts are 64-bit. 18-decimal tokens overflow that at about 18.4 tokens.
- Both trees have depth 3. The plan calls for 20 and 8.

**Licensing.** The original repository states that no project licence has been
selected. Every commit to the components above, in the history of `43a62e4`, is
under Mahesh's Git identity. Another contributor's commits exist on other
branches, mostly in `crates/settlement`. Mahesh should confirm that nobody else
wrote part of the reused code before it is copied. `circomlib` and `snarkjs` are
GPL-3.0.

## Open issues

Security:

1. Credit scores can be farmed by lending to oneself. Not solved.
2. Repayment events are public under a commitment, so FHE does not hide the
   source history from someone who links it. This limits the privacy claim.
3. The proof system needs a trusted setup. A development key is not production
   security.
4. The registry administrator is powerful. Use a multisig before mainnet.

Integration:

5. Lista may have no enforceable due date. Without one, private credit has no
   honest ON_TIME data.
6. Zama on BNB Chain is documented but untested here. The release that supports
   it is not npm's `latest`.
7. It is unknown whether 1Click can refund to a shielded address.
8. 1Click lists no test server, so the first real check may cost real money and
   needs Mahesh's approval.
9. The production init-code hash does not exist until V03.
10. Long-running order progress needs a worker outside Amplify's 60-second limit.

Decisions for Mahesh are listed in the
[team handoff](M00-TEAM-HANDOFF.md#decisions-mahesh-must-make).

## Recommendation

**PASS for M00 scope, subject to Mahesh's independent audit.**

The interfaces are complete, four independent tools agree on the vectors, and no
known defect remains in what M00 covers. Decisions 1 to 4 in the handoff should
be made as part of approval, because they fix encodings and rules that others
will build on.

This is not a statement that the product works. No proof, FHE computation, trade
or loan has been run on BNB Chain.

## To audit

1. Clone the repository and run `npm ci` and `npm test`.
2. Recompute one order commitment and one address by hand with `cast`.
3. Read `shared/solidity/OrderV1.sol` against section 2 of the interfaces.
4. Try to make the fixture API return a payable address or a transaction hash.
5. Decide items 1 to 4.
