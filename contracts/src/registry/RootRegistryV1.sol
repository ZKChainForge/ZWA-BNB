// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IRootRegistryAdminV1} from "@zwa/shared/IRootRegistryAdminV1.sol";

/// @notice Credential and policy root registry implementing IRootRegistryAdminV1.
/// @dev Credential and policy roots have independent version sequences and publishers.
///      A root value can be published only once, including after retirement.
contract RootRegistryV1 is IRootRegistryAdminV1 {
    uint256 private constant BN254_FIELD =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;

    uint64 public constant MAX_GRACE = 1 hours;

    struct CredentialRecord {
        uint64 version;
        uint64 expiresAt;
        uint64 graceEnd;
    }

    struct PolicyRecord {
        uint64 version;
        uint64 expiresAt;
    }

    address public immutable CREDENTIAL_PUBLISHER;
    address public immutable POLICY_PUBLISHER;
    address public immutable GUARDIAN;

    mapping(uint256 root => CredentialRecord record) private _credentials;
    mapping(uint256 root => PolicyRecord record) private _policies;

    uint256 private _currentCredentialRoot;
    uint256 private _currentPolicyRoot;
    uint64 private _credentialVersion;
    uint64 private _policyVersion;
    uint64 private _credentialsRetiredThrough;
    uint64 private _policiesRetiredThrough;

    constructor(address credentialPublisher, address policyPublisher, address guardian_) {
        CREDENTIAL_PUBLISHER = credentialPublisher;
        POLICY_PUBLISHER = policyPublisher;
        GUARDIAN = guardian_;
    }

    modifier onlyCredentialPublisher() {
        if (msg.sender != CREDENTIAL_PUBLISHER) revert Unauthorized();
        _;
    }

    modifier onlyPolicyPublisher() {
        if (msg.sender != POLICY_PUBLISHER) revert Unauthorized();
        _;
    }

    modifier onlyCredentialAdministrator() {
        if (msg.sender != CREDENTIAL_PUBLISHER && msg.sender != GUARDIAN) revert Unauthorized();
        _;
    }

    modifier onlyPolicyAdministrator() {
        if (msg.sender != POLICY_PUBLISHER && msg.sender != GUARDIAN) revert Unauthorized();
        _;
    }

    /// @inheritdoc IRootRegistryAdminV1
    function publishCredentialRoot(
        uint256 root,
        uint64 version,
        uint64 expiresAt,
        uint64 graceSeconds
    ) external onlyCredentialPublisher {
        if (graceSeconds > MAX_GRACE) revert GraceTooLong();
        _validateCredential(root, version, expiresAt);

        uint256 previous = _currentCredentialRoot;
        if (previous != 0) {
            uint64 graceEnd;
            if (graceSeconds != 0) {
                uint64 requestedEnd = uint64(block.timestamp) + graceSeconds;
                uint64 previousExpiry = _credentials[previous].expiresAt;
                graceEnd = requestedEnd < previousExpiry ? requestedEnd : previousExpiry;
            }
            // Zero explicitly closes the previous root when no grace is requested.
            _credentials[previous].graceEnd = graceEnd;
        }
        _storeCredential(root, version, expiresAt, previous);
    }

    /// @inheritdoc IRootRegistryAdminV1
    function publishCredentialRootWithRevocation(
        uint256 root,
        uint64 version,
        uint64 expiresAt,
        bytes32 reason
    ) external onlyCredentialPublisher {
        _validateCredential(root, version, expiresAt);
        uint256 previous = _currentCredentialRoot;
        if (_credentialVersion != 0) {
            _retireCredentials(_credentialVersion, reason);
        }
        _storeCredential(root, version, expiresAt, previous);
    }

    /// @inheritdoc IRootRegistryAdminV1
    function retireCredentialRootsThrough(uint64 version, bytes32 reason)
        external
        onlyCredentialAdministrator
    {
        if (version > _credentialVersion) revert WrongVersion(_credentialVersion);
        if (version <= _credentialsRetiredThrough) revert NothingToRetire();
        _retireCredentials(version, reason);
    }

    /// @inheritdoc IRootRegistryAdminV1
    function publishPolicyRoot(uint256 root, uint64 version, uint64 expiresAt)
        external
        onlyPolicyPublisher
    {
        _validatePolicy(root, version, expiresAt);
        _policies[root] = PolicyRecord(version, expiresAt);
        _currentPolicyRoot = root;
        _policyVersion = version;
        emit PolicyRootPublished(root, version, expiresAt);
    }

    /// @inheritdoc IRootRegistryAdminV1
    function retirePolicyRoot(uint64 version, bytes32 reason) external onlyPolicyAdministrator {
        if (version != _policyVersion) revert WrongVersion(_policyVersion);
        if (version <= _policiesRetiredThrough) revert NothingToRetire();
        _policiesRetiredThrough = version;
        emit PolicyRootRetired(_currentPolicyRoot, version, reason);
    }

    /// @notice Returns the last timestamp at which a credential root is accepted.
    function credentialRootAcceptedUntil(uint256 root) external view returns (uint64) {
        return _acceptedCredentialUntil(root);
    }

    /// @notice Returns whether the exact current policy root and version are authorized.
    function isPolicyAuthorized(uint256 root, uint64 version) external view returns (bool) {
        return version != 0 && root == _currentPolicyRoot && version == _policyVersion
            && version > _policiesRetiredThrough && _policies[root].version == version
            && block.timestamp <= _policies[root].expiresAt;
    }

    /// @inheritdoc IRootRegistryAdminV1
    function currentCredentialRoot()
        external
        view
        returns (uint256 root, uint64 version, uint64 expiresAt)
    {
        return (
            _currentCredentialRoot,
            _credentialVersion,
            _credentials[_currentCredentialRoot].expiresAt
        );
    }

    /// @inheritdoc IRootRegistryAdminV1
    function currentPolicyRoot()
        external
        view
        returns (uint256 root, uint64 version, uint64 expiresAt)
    {
        return (_currentPolicyRoot, _policyVersion, _policies[_currentPolicyRoot].expiresAt);
    }

    function _validateCredential(uint256 root, uint64 version, uint64 expiresAt) private view {
        if (root == 0 || root >= BN254_FIELD) revert InvalidRoot();
        if (_credentials[root].version != 0) revert RootAlreadyUsed();
        uint64 expected = _credentialVersion + 1;
        if (version != expected) revert WrongVersion(expected);
        if (expiresAt <= uint64(block.timestamp)) revert InvalidExpiry();
    }

    function _validatePolicy(uint256 root, uint64 version, uint64 expiresAt) private view {
        if (root == 0 || root >= BN254_FIELD) revert InvalidRoot();
        if (_policies[root].version != 0) revert RootAlreadyUsed();
        uint64 expected = _policyVersion + 1;
        if (version != expected) revert WrongVersion(expected);
        if (expiresAt <= uint64(block.timestamp)) revert InvalidExpiry();
    }

    function _storeCredential(uint256 root, uint64 version, uint64 expiresAt, uint256 previous)
        private
    {
        _credentials[root] = CredentialRecord(version, expiresAt, 0);
        _currentCredentialRoot = root;
        _credentialVersion = version;
        emit CredentialRootPublished(
            root, version, expiresAt, previous, _acceptedCredentialUntil(previous)
        );
    }

    function _retireCredentials(uint64 version, bytes32 reason) private {
        _credentialsRetiredThrough = version;
        emit CredentialRootsRetired(version, reason);
    }

    function _acceptedCredentialUntil(uint256 root) private view returns (uint64) {
        CredentialRecord storage record = _credentials[root];
        if (record.version == 0 || record.version <= _credentialsRetiredThrough) return 0;
        if (record.version == _credentialVersion) return record.expiresAt;
        return record.graceEnd < record.expiresAt ? record.graceEnd : record.expiresAt;
    }
}
