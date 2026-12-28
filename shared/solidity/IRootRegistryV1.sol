// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Read side of the credential and policy root registry, used by the
///         verifier adapter. IRootRegistryAdminV1 defines how roots change.
/// @dev Implemented by Vikram (V02).
interface IRootRegistryV1 {
    /// @notice Last timestamp at which a credential root is accepted, inclusive.
    /// @return acceptedUntil 0 if the root was never approved, was replaced without
    ///         grace, or was retired. The root's own expiry while it is current.
    ///         Otherwise the end of its grace window, never later than its expiry.
    /// @dev Accept only if `acceptedUntil != 0 && block.timestamp <= acceptedUntil`.
    function credentialRootAcceptedUntil(uint256 credentialRoot)
        external
        view
        returns (uint64 acceptedUntil);

    /// @notice True only for the exact (root, version) pair that is current, not
    ///         retired and not expired.
    function isPolicyAuthorized(uint256 policyRoot, uint64 policyVersion)
        external
        view
        returns (bool);
}
