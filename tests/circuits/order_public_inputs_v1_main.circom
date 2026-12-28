pragma circom 2.2.2;

include "../../circuits/interface/order_public_inputs_v1.circom";

// Test-only entry point. No proving key is ever generated from this file.
component main {public [
    credentialRoot,
    policyRoot,
    orderCommitmentHi,
    orderCommitmentLo,
    recipient,
    orderExpiry
]} = OrderPublicInputsV1();
