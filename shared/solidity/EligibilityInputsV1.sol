// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {OrderV1, OrderV1Lib} from "./OrderV1.sol";

/// @notice Public inputs of the eligibility proof. Mirrors shared/src/proof-inputs.ts.
/// @dev Index: 0 credentialRoot, 1 policyRoot, 2 commitment high 128 bits,
///      3 commitment low 128 bits, 4 recipient, 5 order expiry.
library EligibilityInputsV1 {
    error InvalidCredentialRoot();

    uint256 internal constant COUNT = 6;

    /// @dev Input 0 is supplied by the prover. The adapter must accept it only if the
    ///      root registry accepts it now. Inputs 1 to 5 are derived from the order
    ///      here. Never accept those five from a caller.
    function pack(OrderV1 memory order, uint256 credentialRoot)
        internal
        pure
        returns (uint256[6] memory inputs)
    {
        if (credentialRoot == 0 || credentialRoot >= OrderV1Lib.BN254_SCALAR_FIELD) {
            revert InvalidCredentialRoot();
        }
        uint256 digest = uint256(OrderV1Lib.commitment(order));
        inputs[0] = credentialRoot;
        inputs[1] = order.policyRoot;
        inputs[2] = digest >> 128;
        inputs[3] = uint256(uint128(digest));
        inputs[4] = uint256(uint160(order.recipient));
        inputs[5] = uint256(order.expiry);
    }
}
