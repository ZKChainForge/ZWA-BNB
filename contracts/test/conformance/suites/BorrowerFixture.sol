// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IBorrowerRegistryV2} from "@zwa/shared/ICreditSourcesV2.sol";

/// @notice Shared setup for the credit suites. Contains no tests.
abstract contract BorrowerFixture is Test {
    IBorrowerRegistryV2 internal registry;
    address internal authority = makeAddr("enrollment authority");
    bytes32 internal constant ALICE = keccak256("borrower alice");
    bytes32 internal constant BOB = keccak256("borrower bob");
    uint64 internal constant T0 = 1_800_000_000;

    function _deploy(address authority_) internal virtual returns (IBorrowerRegistryV2);

    function setUp() public virtual {
        vm.warp(T0);
        registry = _deploy(authority);
    }

    /// @dev Throwaway keys derived from a label. Never fund them.
    function _consent(string memory who, bytes32 commitment, uint64 expiry)
        internal
        returns (address account, bytes memory signature)
    {
        uint256 key;
        (account, key) = makeAddrAndKey(who);
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(key, registry.consentDigest(account, commitment, expiry));
        signature = abi.encodePacked(r, s, v);
    }

    function _enroll(string memory who, bytes32 commitment) internal returns (address account) {
        bytes memory signature;
        (account, signature) = _consent(who, commitment, T0 + 60);
        vm.prank(authority);
        registry.enroll(account, commitment, T0 + 60, signature);
    }
}
