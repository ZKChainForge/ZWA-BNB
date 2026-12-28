// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Approved credential and policy roots, read by the verifier adapter.
/// @dev Implemented by Vikram (V02).
interface IRootRegistryV1 {
    /// @notice Last timestamp at which a credential root is accepted.
    /// @return acceptedUntil 0 if the root was never approved or was cut off;
    ///         type(uint64).max for the current root; otherwise the end of its grace window.
    /// @dev A rotation that removes any credential MUST give every earlier root
    ///      no grace at all. Otherwise a revoked holder could keep proving
    ///      against the old root until the window closed.
    function credentialRootAcceptedUntil(uint256 credentialRoot)
        external
        view
        returns (uint64 acceptedUntil);

    /// @notice True only for the exact (root, version) pair that is currently approved.
    function isPolicyAuthorized(uint256 policyRoot, uint64 policyVersion)
        external
        view
        returns (bool);
}
