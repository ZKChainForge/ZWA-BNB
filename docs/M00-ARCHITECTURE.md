# M00 architecture

Updated in M00-R2. Most of this describes the target system. **Only the shared
interfaces, vectors, test models and a synthetic fixture API exist.** Nothing below
has been run end to end on BNB Chain.

## Full flow

```mermaid
flowchart TD
  A["Shielded ZEC"] --> B["Wallet approval (Noir Wallet)"]
  B --> C["NEAR Intents (1Click conversion)"]
  C --> D["BNB order address (CREATE2)"]
  D --> E["ZK eligibility verification"]
  E --> F["Asset purchase"]
  F --> G["Customer wallet (self-custodial)"]
  G --> H["Collateral and borrowing"]
  H --> I["Authenticated repayment record"]
  I --> J["Zama FHE eligibility computation"]
  J --> K["Protocol fee waiver"]

  C -. "conversion fails" .-> R1["ZEC refund on origin chain"]
  D -. "order expires" .-> R2["USDT refund to refundTo"]
  J -. "invalid or unavailable" .-> L["Standard fee, loan still available"]
```

The proof is checked twice. The [funding gate](M00-GROUP-A-TRADING.md#11-funding-gate)
includes a read-only check before the service shows a deposit address, so an
ineligible buyer never sends ZEC. The contract checks it again at execution, and only
that check authorizes spending.

## Who builds what

| Stage | Owner | Milestone | M00 state |
|---|---|---|---|
| Wallet approval, 1Click funding | Mahesh | Later | API schema only |
| Order address and factory | Vikram | V03 | Address formula and vectors |
| Eligibility circuit and verifier | Mahesh | M01, V06 | Public-input layout and interface |
| Root and policy registry | Vikram | V02 | Interface |
| Purchase, sale and refund | Vikram | V04, V05 | Order rules and state machine |
| Lending and repayment outcomes | Vikram | V08, V09 | Record format and interface |
| FHE computation and attestation | Akshay | A01 to A08 | Result format and interface |
| Fee waiver | Vikram and Akshay | V10, A08 | Decision rules and tests |

## Order lifecycle

```mermaid
stateDiagram-v2
  [*] --> AWAITING_ELIGIBILITY
  AWAITING_ELIGIBILITY --> AWAITING_PAYMENT
  AWAITING_ELIGIBILITY --> EXPIRED
  AWAITING_ELIGIBILITY --> REFUND_PENDING
  AWAITING_PAYMENT --> PAYMENT_DETECTED
  AWAITING_PAYMENT --> EXPIRED
  PAYMENT_DETECTED --> CONVERSION_PENDING
  CONVERSION_PENDING --> FUNDED
  CONVERSION_PENDING --> REFUND_PENDING
  CONVERSION_PENDING --> FAILED
  FUNDED --> EXECUTION_PENDING
  FUNDED --> REFUND_PENDING
  EXECUTION_PENDING --> COMPLETED
  EXECUTION_PENDING --> FUNDED
  EXECUTION_PENDING --> REFUND_PENDING
  EXPIRED --> REFUND_PENDING
  REFUND_PENDING --> REFUNDED
```

This shows the main paths. The complete table is in
[Group A](M00-GROUP-A-TRADING.md#10-order-states).

## Decisions

| # | Decision | Reason |
|---|---|---|
| 1 | Commit to orders with Keccak over ABI encoding | One rule for Solidity and TypeScript, cheap on chain, compatible with EIP-712 signing later. Poseidon inside the contract would cost more and add a second hash to keep in step. |
| 2 | Use the commitment as the CREATE2 salt | Every term is bound to the address. Funds sent for one order cannot pay for another. |
| 3 | Split the digest into two 128-bit limbs | The digest does not fit the BN254 field. |
| 4 | Make `policyRoot` public | It is private in the existing ZWA circuit. A buyer could otherwise prove against rules they wrote. |
| 5 | Verifier takes the order, not a list of signals | The caller cannot supply signals that disagree with the order. |
| 6 | Bound amounts to 128 bits | `amount * bps` cannot overflow. |
| 7 | Charge fees in the settlement currency | ZWA never receives tokenized securities. |
| 8 | Store a running hash of outcomes in the lending contract | Detects omitted and invented **records** even if an authorized issuer signs them. It does not authenticate ciphertexts. |
| 9 | Bind eligibility to the current history head | A loan that closes badly after the computation voids the result. |
| 10 | Fail closed on waivers, open on ordinary loans | A Zama or relay outage costs a discount, not access. |
| 11 | Make fixture evidence unrepresentable in the schema | A fixture cannot be mistaken for a real transaction. |
| 12 | One service, one database, no microservices | Three people and about two weeks. |
| 13 | Trust an authorized issuer for the link between ciphertexts and records | An FHE input proof cannot show that a value is true. Checking plaintext on chain would make the inputs public. |
| 14 | Refund depends only on the order, the clock and the execution record | Nothing ZWA configures can trap funds. |
| 15 | Bind the ZEC refund address off chain, next to the order | The order encoding stays at 14 fields and the Zcash address stays private. |
| 16 | Zero root grace by default, permanent retirement | One surviving root would keep a revoked credential usable. |
| 17 | Call the credit verifier through a bounded `staticcall` | `try/catch` still lets a broken verifier block a loan. |
| 18 | Approve trading and credit interfaces separately | Trading does not depend on V01 or A01. |
| 19 | One gate for new money, and a separate rule for money already sent | Any doubt stops a new payment. No doubt stops a refund. |
| 20 | The treasury is configuration, with no default | A wrong constant would send fees away for good. |
| 21 | Separate credential publisher, policy publisher and guardian | The role that must act fast can only take permissions away. |

## Stack

| Layer | Choice | State |
|---|---|---|
| Runtime | Node 24.24.0, npm 11 | Used |
| Language | TypeScript 5.9.3, strict | Used. Node runs it directly without a build step. |
| Validation and hashing | zod 4.6.7, @noble/hashes 2.5.1, @noble/curves 2.5.2 | Used |
| Contracts | Solidity 0.8.39, `cancun`, Foundry 1.7.1, forge-std 1.18.0 | Used |
| Circuits | circom 2.2.2, circomlib 2.0.5 | Used for the input layout |
| Proving | snarkjs, Groth16 | M01 |
| Frontend | Next.js and React | Not installed. Pin the version when `app/` starts. |
| Database | PostgreSQL | Not installed |
| FHE | Zama | Undecided. A01 decides. |
| ZEC wallet | `@noir-wallet/sdk` 2.2.1 | Not installed |
| Conversion | NEAR Intents 1Click, OpenAPI 0.1.10 | Not installed |
| Hosting | AWS Amplify | Proposed, see below |

Solidity 0.8.39 contains the fixes for two earlier compiler bugs, in
storage-struct copying and in the Yul optimizer. `cancun` was checked
on 28 December 2026 with read-only calls: `MCOPY`, `TSTORE` and `TLOAD` execute
on BNB Chain mainnet and testnet.

## External systems

Read from vendor documentation or packages on 28 December 2026. Recheck before
relying on any of it.

| System | Verified | Not verified |
|---|---|---|
| 1Click | ZEC and BSC USDT are listed. `EXACT_OUTPUT` exists. Refund types are listed. | Any real quote or swap. Whether a refund can go to a shielded address. The API description lists only a production server, so plan for no testnet. |
| Noir Wallet | Browser extension provider. A shielded send accepts an address, decimal amount and memo. | Any real send. It documents Zcash functions only, so do not assume it holds BNB Chain keys. |
| Zama | Protocol documentation lists BNB Chain 56 and 97. `@fhevm/solidity` 0.14.9 on the `next` tag has configuration for both. | The `latest` release, 0.13.4, has none. Mainnet readiness, latency and cost are unconfirmed. |
| Amplify | Runs Next.js on Node 24 with a 60-second function limit. | A deployment of this app |
| Tokens | USDT and NVDAB report 18 decimals on chain 56. | Liquidity, transfer restrictions, dividend adjustment |
| Lista | The address in the plan has code, and it looks like a proxy. | Market terms, and whether loans have an enforceable due date |

**Amplify and polling.** Waiting for a conversion can take longer than 60
seconds. Order progress needs a scheduled worker with its state in PostgreSQL,
never one long request.
