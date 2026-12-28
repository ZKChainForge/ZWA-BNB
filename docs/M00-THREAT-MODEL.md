# M00 threat model

Scope: the shared interfaces and the planned flow that uses them. Updated in
M00-R2. "Tested" means a test covers the encoding, the reference rule or a test
model. **It does not mean a deployed contract enforces it, because no contract
exists yet.**

## What must hold

1. Funds for an order can only buy that order's asset for its recipient, or
   return to its refund address.
2. No purchase completes without a valid eligibility proof for that exact order.
3. No fee is waived without an authentic, current, matching positive result.
4. A failure in ZWA, the FHE network or a credential or credit issuer never traps
   funds and never blocks a refund. A restriction by the **asset** issuer can hold
   a refund of its token. ZWA does not bypass it.
5. The system never claims a transaction, proof or balance that it did not check.

## Trust assumptions

| Party | Trusted for | Not trusted for |
|---|---|---|
| Credential issuer | Correct investor facts, and reporting removals as removals | Seeing a holder's trades |
| Credit issuer | **That each ciphertext encrypts the class of its public record.** Nothing else can check it. | Completeness or truth of the records: checked against the source contract |
| Enrollment authority | One commitment per person | Attaching accounts without their consent |
| Correction authority | Correct corrections | Editing or deleting a record |
| Credential publisher | Publishing credential roots, and reporting removals as removals | Publishing policies |
| Policy publisher | Publishing policy roots | Publishing credential roots |
| Emergency guardian | Pausing, and retiring roots | **Granting anything.** It cannot publish a root. |
| Token list administrator | Approving tokens, markets and caps | Moving order funds |
| Chain data that the service reads | Being current and correct. The service checks its age, not its honesty. | Anything on chain. The factory checks again. |
| Service and relayer | Availability | Order terms, recipient, eligibility |
| 1Click | Converting and delivering funds, and naming the right deposit address | Proof of delivery: checked on BNB Chain |
| Zama network | Correct computation and decryption | Lending availability |
| Groth16 setup | At least one honest participant | A development key provides no such assurance |

A compromised publisher can approve a malicious root of its own kind. The guardian
can stop it, and a pause never blocks a refund. Use a multisig for every role, and
give no two roles to the same key. A compromised guardian can stop trading, but it
can admit nobody and take nothing.

A compromised **credit issuer** can obtain false fee waivers, or deny deserved
ones. No contract can detect it. The loss is limited to ZWA's own fee. See
[Group B, section 1](M00-GROUP-B-CREDIT.md#1-what-is-trusted) for the response.

## Orders and funding

| Threat | Mitigation | M00 |
|---|---|---|
| Any term changed after funding | All 14 fields are bound to the address | Tested, all 14 |
| Replay on another chain or factory | `chainId` and `factory` are bound and checked | Tested |
| Wide values truncated by Solidity | ABI decoder rejects them | Tested |
| Same nonce reused with new terms | Unique per chain and factory | Reference tested |
| Rounded or floating-point amounts | Decimal strings and integers only | Tested |
| Wrong token decimals | Configured decimals. BSC USDT is 18. | Tested |
| Funds sent to an address nobody can deploy | The [funding gate](M00-GROUP-A-TRADING.md#11-funding-gate) recomputes the address and compares the init-code hash and the address with the factory's | Tested with synthetic chain state. V03 for the real factory. |
| Customer asked to pay for an order that cannot execute | One gate with 18 conditions. Its authorization is the only way to show a payment instruction. | Tested, each condition alone |
| Customer asked to pay twice | No instruction once a deposit is seen | Tested |
| Payment instruction replayed, copied or kept too long | An authorization works once, for one order, for 60 seconds. The chain state behind it is at most 60 seconds old when it is made. | Tested |
| 1Click deposit address belongs to another quote | **Not detectable by the customer.** The gate checks every other term of the quote. | Trusted |
| Fees sent to a wrong or missing treasury | No default. Deployment check, constructor rule and live comparison. | Tested. Control of the address is not. |
| Tokens stranded in the factory or a token contract | Rejected as recipient or refund address | Tested |
| Execution and refund both possible | Windows do not overlap at the expiry second | Tested |
| Expiry so distant that a refund never opens | At most 24 hours when an address is issued | Tested |
| Refund blocked by a proof, policy, token list, pause or adapter | The refund rule has no parameter for any of them | Tested with a model factory |
| Order executed again after its contract self-destructs | Permanent record in the factory | Tested with a model factory |
| ZEC refund address swapped after creation | Bound in the funding request. A different request is refused. | Tested |
| SELL refund sends a restricted token to an unapproved address | `refundTo` must equal the proven `recipient` | Tested |
| Asset issuer blocks the refund address | Balance waits at the order address. **Not bypassed.** | Tested with a model token |
| 1Click reports success with no BNB funds | `SUCCESS` alone never sets `FUNDED` | Tested |
| Late or surplus funds | Late-funds transitions, refund callable after expiry | States tested, contract V05 |
| Chain reorganization | Act only on finalized blocks | Later milestone |
| Token pauses, taxes or rebases | Approved list, measured balance changes | V01, V02, V04 |
| Sandwich attack on the swap | `minOutput` is net and committed | Bound, enforcement V04 |

## Eligibility proof

| Threat | Mitigation | M00 |
|---|---|---|
| Buyer proves against their own policy | `policyRoot` is public and must be approved | Interface |
| Proof reused for another order | Commitment limbs are public inputs | Packing tested |
| Recipient replaced | Bound as an input and in the commitment | Packing tested |
| Aliased digest encoding | Limbs constrained to 128 bits | Tested in circom |
| Caller supplies mismatched inputs | The adapter derives five of the six inputs from the order | Interface |
| Prover supplies a credential root of their own tree | The sixth input comes from the prover, so the adapter must check it in the root registry | Interface. The registry rule is tested with a model. |
| Silent fallback accepted as success | Selector must be returned | Interface |
| Revoked credential used in a grace window | A revocation retires every earlier root at once | Tested with a model registry |
| Retired root reactivated | A root value is used once, ever | Tested with a model registry |
| Publisher labels a removal as an addition | **Not detectable on chain.** `assertAdditionsOnly` runs off chain. | Trusted |
| Funded order stranded by a root rotation | Its owner submits a new proof for the same order | Tested |
| Copied transaction | Recipient is bound, so copying it changes nothing for the buyer | Bound, V04 |
| Malleable proof used as an identifier | Prohibited. Use order state. | Documented |
| Weak trusted setup | Label a development key as such | M01 |
| Mock verifier in a release | Repository test blocks mocks outside test folders | Tested |

## Credit

| Threat | Mitigation | M00 |
|---|---|---|
| Hidden bad loan in the records | Count and head checked against the source | Tested |
| Invented loan in the records, even by an authorized issuer | Head mismatch | Tested |
| **Encrypted values that differ from the records** | The issuer signs the exact input identifiers. Its honesty is trusted. | Substitution tested. Issuer honesty cannot be. |
| Encrypted inputs made for another contract, chain or key | Encryption domain in the attestation | Tested, provisional |
| Attestation replayed or outdated | Strictly increasing version, 24-hour limit | Tested |
| Borrower enrolls again to erase a history | Permanent account mapping | Tested with a model registry |
| Bad loans attached to someone else | The account must sign its enrollment | Tested with a model registry |
| Record corrected or moved | Corrections append, and may change only the outcome | Tested |
| Loan without a deadline shown as on time | Own outcome, excluded from both counts | Tested |
| Duplicate, reordered or unfinalized events | Sequence, uniqueness and finality checks | Reference tested |
| Result reused for another loan or borrower | Bound to terms, borrower, destination and nonce | Reference tested |
| Loan closes badly after the computation | Bound to the current head | Reference tested |
| Outage or bad data grants a waiver | Every failure path denies it | Reference tested |
| Broken or hostile verifier blocks borrowing | Bounded `staticcall`, standard fee. `try/catch` is not enough. | Tested, 8 audit cases and more |
| Plaintext scoring presented as FHE | Oracle confined to `tests/reference/` | Tested |
| Self-lending to build a good score | **Not solved** | Open |
| Many identities per person | **Not solved.** Depends on enrollment. | A02 |
| Small, unequal or unsupported loans distort the score | **Not solved.** See Group B, section 7. | Proposals listed |
| Consent to one policy version used for another | **Not solved.** Gap G1 in Group B, section 10. | Before A02 and A07 |
| Long history makes the credit check too expensive | **Not solved.** Gap G2 in Group B, section 10. Borrowing still works. | Before A03 and A06 |
| Waiver granted before the design is proven | Live waivers are disabled in the schema and in the configuration check | Tested |

**Known weakness.** Anyone can take and repay loans with their own capital to
reach 80%. The policy is a demonstration, not underwriting. Keep the benefit
small, and do not describe the result as creditworthiness.

## Service

| Threat | Mitigation | State |
|---|---|---|
| Someone reads or acts on another customer's order | Signed requests. A non-owner gets 404. | Tested on the fixture |
| Captured request sent again | Single-use nonce, 5-minute limit, bound to audience, path and body | Tested |
| Fixture reaches production | Refuses to start, and `assertLiveConfig` refuses placeholder values | Tested |
| Unusual HTTP input stops the server | Method allowlist, size limit, no unhandled error | Tested |
| Private values in logs | Redaction shows only allowlisted fields | Tested. **Nothing calls it yet: no live service exists.** |
| Secret committed | Scanner in `npm test`. It never prints the value. | Tested |

## Privacy limits

State these plainly in the submission.

- A shielded ZEC spend hides the Zcash sender. The BNB Chain side is public:
  order address, amounts, asset, recipient, loans and collateral.
- 1Click sees both sides of the conversion. Amounts and timing can link them.
- The eligibility proof hides which credential was used, not the size of the
  credential set. With ten test credentials the anonymity set is at most ten.
- Repayment outcomes are emitted in clear by the lending contract under a
  `borrowerCommitment`, and enrollment links accounts to that commitment in
  public. FHE hides the computation, not those source events. Anyone can compute
  the score from public data. Do not call this a private repayment history.
- The eligibility bit becomes public when it is used, as does the waived fee.

The fourth point limits what "private credit" can claim. Akshay and Mahesh
should settle the wording in A01.

## Not covered in M00

Production contracts, the circuit's soundness, a trusted setup, key management,
hosting, wallet phishing, and legal restrictions on tokenized securities.
