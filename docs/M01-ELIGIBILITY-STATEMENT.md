# M01 eligibility statement

What the M01 circuit must prove. **This is a specification. No eligibility circuit,
key or verifier exists.** `circuits/interface/order_public_inputs_v1.circom` is a
range check for the interface: it accepts any values in range. It does not verify
investor eligibility and proves nothing about an investor.

## Statement

> I know a secret and a credential issued to it, such that:
>
> 1. the credential is a leaf of the tree with root `credentialRoot`;
> 2. I know the holder secret that the credential is bound to;
> 3. the credential's class and jurisdiction form an entry of the policy tree with
>    root `policyRoot`;
> 4. `recipient` is in the credential's set of authorized addresses;
> 5. the credential does not expire before `orderExpiry`;
> 6. all of this holds for the order with commitment
>    (`orderCommitmentHi`, `orderCommitmentLo`).

All six parts are mandatory. A circuit that omits one is not an M01 circuit.

## Public inputs

| Index | Signal | Range | Where the adapter gets it |
|---|---|---|---|
| 0 | `credentialRoot` | 1 to r-1 | **Supplied by the prover.** Accepted only if the root registry accepts it now. |
| 1 | `policyRoot` | 1 to r-1 | Derived: `order.policyRoot` |
| 2 | `orderCommitmentHi` | 0 to 2^128-1 | Derived: `uint256(commitment) >> 128` |
| 3 | `orderCommitmentLo` | 0 to 2^128-1 | Derived: `uint256(commitment) mod 2^128` |
| 4 | `recipient` | 1 to 2^160-1 | Derived: `uint160(order.recipient)` |
| 5 | `orderExpiry` | 1 to 2^64-1 | Derived: `order.expiry` |

The caller passes three things: the order, `credentialRoot` and the proof. The order
does not contain a credential root, so input 0 cannot be derived from it. The adapter
takes input 0 from the caller and checks it against the root registry. It derives
inputs 1 to 5 from the immutable order and never accepts any of those five from the
caller. It also checks `policyRoot` together with `policyVersion` in the registry.

This table and this paragraph are the same as in [Group A, section
5](M00-GROUP-A-TRADING.md#5-eligibility-proof). A test compares them.

## Private inputs

| Name | Range | Notes |
|---|---|---|
| `holderSecret` | field | Created by the holder. The issuer receives only its commitment. |
| `authorityCommitment` | field | Identifies the issuing authority |
| `investorClass` | 8 bits | |
| `jurisdiction` | 16 bits | |
| `credentialExpiry` | 64 bits | |
| `credentialNonce` | 64 bits | |
| `recipientSetRoot` | field | Root of the authorized addresses |
| `recipientSalt` | field | Hides the address in its leaf |
| Recipient path | 4 siblings, 4 bits | Up to 16 addresses |
| Credential path | 20 siblings, 20 bits | Up to 2^20 credentials |
| Policy path | 8 siblings, 8 bits | Up to 256 (class, jurisdiction) pairs |

Depths and hash inputs are the plan for M01 and are not frozen. A change does not
affect Group A, because only the public inputs cross that boundary.

## Constraints

```
holder        = Poseidon(D_HOLDER, holderSecret)
meta          = Poseidon(D_META, investorClass, jurisdiction, credentialExpiry)
recipientLeaf = Poseidon(D_RECIPIENT, recipient, recipientSalt)
MerkleRoot(recipientLeaf, recipient path)   === recipientSetRoot
leaf          = Poseidon(D_CREDENTIAL, authorityCommitment, holder, meta, credentialNonce, recipientSetRoot)
MerkleRoot(leaf, credential path)           === credentialRoot
policyLeaf    = Poseidon(D_POLICY, investorClass, jurisdiction)
MerkleRoot(policyLeaf, policy path)         === policyRoot
credentialExpiry >= orderExpiry
```

- Range-check `investorClass`, `jurisdiction`, `credentialExpiry` and
  `credentialNonce`. A comparison is sound only on range-checked values.
- Constrain every path bit to 0 or 1. Fix each depth, so that an inner node cannot
  be offered as a leaf.
- Use new domain constants for the BNB credential and recipient leaves. The
  original ZWA credential binds a Zcash receiver, and must not verify here.
- Use `<==` or `===`. A witness-only `assert` or `<--` alone is not a constraint.
  A regression test already checks this for the interface circuit, at R1CS level.

## How each public input takes part

An input that appears in no constraint is not bound: a Groth16 proof would verify
for any value of it.

| Input | Bound by |
|---|---|
| `credentialRoot` | Equality with the computed credential root. Nonzero. |
| `policyRoot` | Equality with the computed policy root. Nonzero. |
| `orderCommitmentHi`, `orderCommitmentLo` | 128-bit range checks. These put both limbs into the constraint system and make the encoding unique. |
| `recipient` | Input to `recipientLeaf`, a 160-bit range check, nonzero |
| `orderExpiry` | The comparison with `credentialExpiry`, a 64-bit range check, nonzero |

**The full 256-bit commitment is kept.** The two limbs hold all 256 bits, so no two
commitments share an encoding. Never reduce the digest modulo the field.

**The circuit does not open the commitment.** It does not know that `policyRoot`,
`recipient` and `orderExpiry` are the order's own. The adapter guarantees it by
deriving inputs 1 to 5 from one order.

**The circuit does not know which credential root is genuine.** Anyone can build a
tree and prove membership in it. The registry check on input 0 is what makes the
statement mean anything, so the adapter must never skip it.

## Checked outside the circuit

| Check | By |
|---|---|
| `credentialRoot`, supplied by the prover, is accepted now | Registry, asked by the adapter |
| (`policyRoot`, `policyVersion`) is current | Registry, asked by the adapter |
| Chain, factory, expiry, one execution | Factory |
| `recipient` is the address that receives the asset | Factory |
| Issuer facts are true | Nobody. The issuer is trusted. |

"Valid through order time" means `credentialExpiry >= orderExpiry`. Execution is
only possible up to `orderExpiry`, so it covers every possible execution time.

## Tests M01 must deliver

Each must fail at proof or constraint level, not only in the witness calculator.

| Case | Expected |
|---|---|
| Valid proof for BUY and for SELL | Accepted |
| Leaf not in the tree, or a wrong sibling or path bit | Rejected |
| Wrong holder secret | Rejected |
| Class or jurisdiction not in the policy | Rejected |
| Recipient not in the set | Rejected |
| Credential expiring one second before the order | Rejected. Equal is accepted. |
| Each of the six public inputs changed in turn after proving | Rejected |
| Valid proof under a credential root that the registry never accepted, or retired | Rejected by the adapter |
| Proof of one order used for another | Rejected |
| `x + r` in place of any public input | Rejected by the adapter |
| A path bit that is neither 0 nor 1, or an out-of-range attribute | Rejected |
| Removing any single constraint | Some test fails |

Also required: the vectors in `proof-inputs-v1.json` unchanged, a stated setup
procedure, and a clear label on any development key. A key from a single-party setup
gives no soundness assurance and must never guard real funds.

## Privacy

The proof hides which credential was used, not how many exist. With ten test
credentials the anonymity set is at most ten. `recipient` is public. The salts stop
anyone from testing whether another address belongs to the same credential.
