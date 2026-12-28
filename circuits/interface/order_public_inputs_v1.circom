pragma circom 2.2.2;

include "circomlib/circuits/bitify.circom";

// Range constraints for the public inputs of the ZWA eligibility proof, v1.
//
// THIS IS NOT AN ELIGIBILITY CIRCUIT. It proves nothing about an investor. It
// fixes the signal names, order and ranges that the M01 circuit must reuse, so
// that they can be tested against the TypeScript and Solidity encoders now.
//
// Declaration order is the public-signal order:
//   0 credentialRoot, 1 policyRoot, 2 orderCommitmentHi, 3 orderCommitmentLo,
//   4 recipient, 5 orderExpiry
//
// The order digest is a public value that the circuit does not open, so nothing
// else would constrain its limbs. The range checks put both limbs into the
// constraint system, as well as making their encoding unique.
template OrderPublicInputsV1() {
    signal input credentialRoot;
    signal input policyRoot;
    signal input orderCommitmentHi;
    signal input orderCommitmentLo;
    signal input recipient;
    signal input orderExpiry;

    component hiRange = Num2Bits(128);
    hiRange.in <== orderCommitmentHi;

    component loRange = Num2Bits(128);
    loRange.in <== orderCommitmentLo;

    component recipientRange = Num2Bits(160);
    recipientRange.in <== recipient;

    component expiryRange = Num2Bits(64);
    expiryRange.in <== orderExpiry;

    // The documented ranges start at 1, as the TypeScript and Solidity encoders
    // enforce. An inverse exists only for a nonzero value.
    signal recipientInverse <-- recipient != 0 ? 1 / recipient : 0;
    recipient * recipientInverse === 1;

    signal expiryInverse <-- orderExpiry != 0 ? 1 / orderExpiry : 0;
    orderExpiry * expiryInverse === 1;

    signal credentialRootInverse <-- credentialRoot != 0 ? 1 / credentialRoot : 0;
    credentialRoot * credentialRootInverse === 1;

    signal policyRootInverse <-- policyRoot != 0 ? 1 / policyRoot : 0;
    policyRoot * policyRootInverse === 1;
}
