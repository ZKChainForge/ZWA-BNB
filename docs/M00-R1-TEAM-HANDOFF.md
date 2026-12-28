# M00-R1 team handoff

Replaces the [M00 handoff](M00-TEAM-HANDOFF.md). **Do not start on this version until
Mahesh confirms that the re-audit passed and names a commit.**

**Update from M00-R2.** The tasks below are still right. In addition:

- `authorizeFunding` is now the only rule for asking a customer for money. Passing
  `requireIssuable` alone is not enough. [Group A, section
  11](M00-GROUP-A-TRADING.md#11-funding-gate).
- V02: three separate roles. [Section 12](M00-GROUP-A-TRADING.md#12-approved-parameters).
- V04: call `ProtocolFeesV1.requireTreasury`, and measure the execution gas on the real
  route before anyone fixes a gas budget.
- V06: the adapter takes the credential root from the prover and checks it in the
  registry. It derives the other five inputs. [Section
  5](M00-GROUP-A-TRADING.md#5-eligibility-proof).
- A01, A02, A03, A06, A07: two gaps to close. [Group B, section
  10](M00-GROUP-B-CREDIT.md#10-before-any-live-waiver).

Read `AGENTS.md`, [Shared interfaces](M00-SHARED-INTERFACES.md) and the document of
your group. Then:

```sh
git submodule update --init
nvm use            # Node 24.24.0
npm ci
npm test           # every line must say PASS
```

You also need Foundry 1.7.1, circom 2.2.2 and Python 3. Reproduce the vectors you
depend on with your own code, from the JSON files only. A copied bug would pass.

## What changed for you

| Before | Now |
|---|---|
| Wrap the credit verifier in `try/catch` | **Wrong.** Use `CreditVerifierCallV2`. |
| One status for all interfaces | Group A can freeze. Group B is provisional. |
| Version 1 credit types | Withdrawn. Use the `V2` types. |
| Root rotation described in a comment | `IRootRegistryAdminV1` and a suite |
| The factory's checks as one list | Separate issue, execute and refund rules |
| A SELL reverts if the fee passes `maxFee` | The fee is capped |

The order encoding, CREATE2 formula and proof inputs did not change.

## Vikram

| Task | Needs | Ready |
|---|---|---|
| V00, V01 | An approved commit, a read-only BNB Chain RPC endpoint | After approval |
| V02 registry | Group A approval. V01 for the token list. | After approval |
| V03 factory | Group A approval | After approval |
| V04, V05 | V03, fee recipient | No |
| V06 | Verifier, key hash and proofs from Mahesh | No |
| V08, V09 | V01, and Group B leaving provisional status | No |
| V10 | Akshay A06 | No |

**V01 must answer** for each candidate market: does the market enforce a maturity, and
what happens at term end? The answer decides whether `MARKET_MATURITY` is ever used.
Also report transfer restrictions of each asset, including who can block an address.

**V02.** Implement `IRootRegistryAdminV1`. Test it by extending the suite and
returning your contract from its deploy hook:

```solidity
contract MyRegistryTest is RootRegistryConformance { /* implement _deploy */ }
```

**V03 to V05.** Follow `IOrderFactoryV1`. In particular:

- The factory is immutable and cannot pause refunds.
- `refund` uses only `OrderPolicyV1.requireRefundable`. Add no other check.
- Write `executedAt` before any external call, and never clear it. Do not use code at
  the order address as evidence.
- `requireIssuable` is for the service. Never call it from `refund`.
- If the token refuses the refund transfer, let it revert. Do not add a way around it.

**V08 to V10.** Not yet. Then extend `LoanOutcomeSourceConformance`, read the borrower
commitment from the registry yourself, store terms hash and opening time at opening,
and record every terminal loan in the transaction that closes it.

Do not modify `shared/`, `contracts/test/conformance/`, `tests/`, `foundry.toml` or
`docs/M0*`. The contracts in `conformance/reference/` are test models, not a starting
point.

## Akshay

| Task | Needs | Ready |
|---|---|---|
| A00, A01 | An approved commit, Zama documentation | After approval |
| A02 | A01 | Design only |
| A03 | A01, A02 | No |
| A04, A05 | A01 shows real arithmetic and decryption | No |
| A06 | A05, an agreed attestation method | No |
| A07, A08 | V09, A06, V10 | No |

**A01 must confirm or correct** the facts in
[Group B, section 6](M00-GROUP-B-CREDIT.md#encrypted-inputs-provisional). We read them
in published source and never ran them:

1. An external handle is a `bytes32` derived from the ciphertext.
2. An input proof binds handles to the direct caller, the consumer and the chain.
3. A proof covers at most 255 handles. How are several proofs combined for a longer
   history?
4. **An empty input proof skips verification** and checks access rights only. Show
   that the consumer rejects it.
5. What identifies the network key, for `networkContext`?
6. Is a result authenticated by a native decryption proof or by a relay?

Record exact package versions. On 28 December 2026 npm's `latest` for
`@fhevm/solidity` was 0.13.4, without a BNB Chain configuration, and `next` was 0.14.9
with chains 56 and 97. A01 needs a real encrypt, compute and decrypt transcript. Do not
deploy or spend without Mahesh's approval.

**A02 must propose** how a borrower commitment is derived, who enrolls borrowers and
how duplicates are found, and how a contract wallet can consent. Extend
`BorrowerRegistryConformance` for your registry.

**Say it correctly.** The issuer is trusted for the ciphertexts. The repayment history
is public. The policy is a demonstration. `tests/reference/credit-oracle.ts` is not
FHE.

Do not modify `shared/`, `contracts/`, `tests/` or `docs/M0*`. Use your own toolchain
and lockfile in `credit/`.

## Mahesh

| Task | Needs | Ready |
|---|---|---|
| Approve Group A | Re-audit | Waiting |
| M01 circuit | Group A approval. [Statement](M01-ELIGIBILITY-STATEMENT.md) is written. | After approval |
| Order service | Group A approval | After M01 |

The service must keep the funding request digest and the order nonce under unique
database indexes, written in one transaction. It must run `assertLiveConfig` before it
shows any address, and log only through `redact`.

**Decisions open:** the fee recipient, the scoring proposals, gas for a new recipient
before V04, the repository licence, and advice on who may trade tokenized securities
before any mainnet trade.

## Handoffs

| From | To | Artifact |
|---|---|---|
| Mahesh | Both | Approved commit |
| Vikram V01 | Both | Go or no-go for trading and lending, and the deadline answer |
| Akshay A01 | Both | Confirmed Zama facts and the attestation method |
| Vikram V03 | Mahesh | Factory ABI and production init-code hash |
| Mahesh M01 | Vikram V06 | Verifier, key hash, valid and invalid proofs |
| Vikram V09 | Akshay A07 | Event source and finality rule |
| Akshay A06 | Vikram V10 | Result verifier and test results |
