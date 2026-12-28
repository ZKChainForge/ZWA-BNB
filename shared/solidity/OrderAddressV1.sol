// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {OrderV1, OrderV1Lib} from "./OrderV1.sol";

/// @notice Order address prediction. Mirrors shared/src/create2.ts.
/// @dev The factory must deploy with `salt = commitment(order)` and with exactly
///      the init code whose keccak256 is `initCodeHash`.
library OrderAddressV1 {
    error InvalidInitCodeHash();

    bytes32 internal constant EMPTY_CODE_HASH = keccak256("");

    function predict(OrderV1 memory order, bytes32 initCodeHash) internal pure returns (address) {
        if (initCodeHash == bytes32(0) || initCodeHash == EMPTY_CODE_HASH) {
            revert InvalidInitCodeHash();
        }
        return create2Address(order.factory, OrderV1Lib.commitment(order), initCodeHash);
    }

    /// @dev Raw EIP-1014 formula.
    function create2Address(address deployer, bytes32 salt, bytes32 initCodeHash)
        internal
        pure
        returns (address)
    {
        return address(
            uint160(
                uint256(keccak256(abi.encodePacked(bytes1(0xff), deployer, salt, initCodeHash)))
            )
        );
    }
}
