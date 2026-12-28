// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IRootRegistryV1} from "./IRootRegistryV1.sol";

/// @notice Publication, rotation and revocation of roots. Implemented by Vikram (V02).
/// @dev Rules that contracts/test/conformance/suites/RootRegistryConformance.sol checks:
///      - Credential and policy roots live in separate domains with separate
///        publishers. A guardian may retire but never publish.
///      - Versions go up by exactly one. A root value is used once, ever, so a
///        retired root cannot come back under a new version.
///      - The default grace is zero. Only an additions-only rotation may ask for
///        some, up to MAX_GRACE, and it never outlives the old root's own expiry.
///      - A revocation retires EVERY earlier root in the same transaction,
///        including roots still in grace from earlier rotations, because each of
///        them would keep the revoked credential provable.
///      - Retirement is permanent. No function undoes it.
interface IRootRegistryAdminV1 is IRootRegistryV1 {
    error Unauthorized();
    error InvalidRoot();
    error RootAlreadyUsed();
    error WrongVersion(uint64 expected);
    error InvalidExpiry();
    error GraceTooLong();
    error NothingToRetire();

    event CredentialRootPublished(
        uint256 indexed root,
        uint64 indexed version,
        uint64 expiresAt,
        uint256 indexed previousRoot,
        uint64 previousAcceptedUntil
    );
    /// @notice Every credential root with version <= throughVersion is retired for good.
    event CredentialRootsRetired(uint64 indexed throughVersion, bytes32 reason);
    event PolicyRootPublished(uint256 indexed root, uint64 indexed version, uint64 expiresAt);
    event PolicyRootRetired(uint256 indexed root, uint64 indexed version, bytes32 reason);

    /// @notice Largest grace an additions-only rotation may ask for: one hour.
    function MAX_GRACE() external view returns (uint64);

    /// @notice Routine rotation that only added credentials.
    /// @dev The registry cannot see leaves. The publisher must first run
    ///      `assertAdditionsOnly` (shared/src/root-registry.ts) and is trusted for it.
    /// @param graceSeconds how long the previous root stays valid; use 0 by default
    function publishCredentialRoot(
        uint256 root,
        uint64 version,
        uint64 expiresAt,
        uint64 graceSeconds
    ) external;

    /// @notice Rotation that removed or changed a credential. Retires all earlier
    ///         roots and has no grace parameter.
    function publishCredentialRootWithRevocation(
        uint256 root,
        uint64 version,
        uint64 expiresAt,
        bytes32 reason
    ) external;

    /// @notice Emergency stop: retire every root up to a version, without a replacement.
    function retireCredentialRootsThrough(uint64 version, bytes32 reason) external;

    /// @notice Replaces the current policy at once. Orders bound to the old policy
    ///         can no longer execute and are refunded after expiry.
    function publishPolicyRoot(uint256 root, uint64 version, uint64 expiresAt) external;

    function retirePolicyRoot(uint64 version, bytes32 reason) external;

    function currentCredentialRoot()
        external
        view
        returns (uint256 root, uint64 version, uint64 expiresAt);

    function currentPolicyRoot()
        external
        view
        returns (uint256 root, uint64 version, uint64 expiresAt);
}
