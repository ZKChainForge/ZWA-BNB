# M00 threat model

Scope: the shared interfaces and the planned flow that uses them. "Tested" means
an M00 test covers the encoding or reference rule. **It does not mean a deployed
contract enforces it, because no contract exists yet.**

## What must hold

1. Funds for an order can only buy that order's asset for its recipient, or
   return to its refund address.
2. No purchase completes without a valid eligibility proof for that exact order.
3. No fee is waived without an authentic, current, matching positive result.
4. A failure in ZWA, the FHE network or an issuer never traps funds and never
   blocks a refund.
5. The system never claims a transaction, proof or balance that it did not check.

## Trust assumptions

| Party | Trusted for | Not trusted for |
|---|---|---|
| Credential issuer | Correct investor facts | Seeing a holder's trades |
| Repayment issuer | Delivering records | Completeness or truth: checked against the source contract |
| Registry administrator | Approving roots, policies and tokens | Moving order funds |
| Service and relayer | Availability | Order terms, recipient, eligibility |
| 1Click | Converting and delivering funds | Proof of delivery: checked on BNB Chain |
| Zama network | Correct computation and decryption | Lending availability |
| Groth16 setup | At least one honest participant | A development key provides no such assurance |

A compromised registry administrator can approve a malicious policy root or
token. Use a multisig and a pause that never blocks refunds.

## Orders and funding

| Threat | Mitigation | M00 |
|---|---|---|
| Any term changed after funding | All 14 fields are bound to the address | Tested, all 14 |
| Replay on another chain or factory | `chainId` and `factory` are bound and checked | Tested |
| Wide values truncated by Solidity | ABI decoder rejects them | Tested |
| Same nonce reused with new terms | Unique per chain and factory | Reference tested |
| Rounded or floating-point amounts | Decimal strings and integers only | Tested |
| Wrong token decimals | Configured decimals. BSC USDT is 18. | Tested |
| Funds sent to an address nobody can deploy | Confirm the init-code hash before showing an address | V03, later milestone |
| Tokens stranded in the factory or a token contract | Rejected as recipient or refund address | Tested |
| Execution and refund both possible | Windows do not overlap at the expiry second | Tested |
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
| Caller supplies mismatched inputs | Adapter derives them from the order | Interface |
| Silent fallback accepted as success | Selector must be returned | Interface |
| Revoked credential used in a grace window | No grace on a rotation that removes a credential | Interface, V02 |
| Copied transaction | Recipient is bound, so copying it changes nothing for the buyer | Bound, V04 |
| Malleable proof used as an identifier | Prohibited. Use order state. | Documented |
| Weak trusted setup | Label a development key as such | M01 |
| Mock verifier in a release | Repository test blocks mocks outside test folders | Tested |

## Credit

| Threat | Mitigation | M00 |
|---|---|---|
| Hidden bad loan | Count and head checked against the source | Reference tested |
| Invented loan, even by an authorized issuer | Head mismatch | Reference tested |
| Duplicate, reordered or unfinalized events | Sequence, uniqueness and finality checks | Reference tested |
| Result reused for another loan or borrower | Bound to terms, borrower, destination and nonce | Reference tested |
| Loan closes badly after the computation | Bound to the current head | Reference tested |
| Outage or bad data grants a waiver | Every failure path denies it | Reference tested |
| Outage blocks borrowing | `try/catch` with a gas cap, standard fee | Rule only, V10 |
| Plaintext scoring presented as FHE | Oracle confined to `tests/reference/` | Tested |
| Self-lending to build a good score | **Not solved** | Open |
| Many identities per person | **Not solved.** Depends on enrollment. | A02 |

**Known weakness.** Anyone can take and repay loans with their own capital to
reach 80%. The policy is a demonstration, not underwriting. Keep the benefit
small, and do not describe the result as creditworthiness.

## Privacy limits

State these plainly in the submission.

- A shielded ZEC spend hides the Zcash sender. The BNB Chain side is public:
  order address, amounts, asset, recipient, loans and collateral.
- 1Click sees both sides of the conversion. Amounts and timing can link them.
- The eligibility proof hides which credential was used, not the size of the
  credential set. With ten test credentials the anonymity set is at most ten.
- Repayment outcomes are emitted in clear by the lending contract under a
  `borrowerCommitment`. FHE hides the computation, not those source events.
  Anyone who links the commitment to a person sees the history.
- The eligibility bit becomes public when it is used, as does the waived fee.

The fourth point limits what "private credit" can claim. Akshay and Mahesh
should settle the wording in A01.

## Not covered in M00

Production contracts, the circuit's soundness, a trusted setup, key management,
hosting, wallet phishing, and legal restrictions on tokenized securities.
