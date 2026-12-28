// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IRootRegistryAdminV1} from "@zwa/shared/IRootRegistryAdminV1.sol";

/// @notice TEST ONLY. Shows that the registry rules can be met together. It is not
///         the V02 contract, was not audited and must never be deployed.
contract TestRootRegistry is IRootRegistryAdminV1 {
    uint256 private constant FIELD =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint64 public constant MAX_GRACE = 1 hours;

    struct Entry {
        uint64 version; // 0 = never published
        uint64 expiresAt;
        uint64 graceEnd; // set when a successor is published
    }

    address public immutable CREDENTIAL_PUBLISHER;
    address public immutable POLICY_PUBLISHER;
    address public immutable GUARDIAN;

    mapping(uint256 root => Entry) private _credentials;
    mapping(uint256 root => Entry) private _policies;
    uint256 private _credentialRoot;
    uint256 private _policyRoot;
    uint64 private _credentialVersion;
    uint64 private _policyVersion;
    uint64 private _credentialsRetiredThrough;
    uint64 private _policiesRetiredThrough;

    constructor(address credentialPublisher, address policyPublisher, address guardian) {
        CREDENTIAL_PUBLISHER = credentialPublisher;
        POLICY_PUBLISHER = policyPublisher;
        GUARDIAN = guardian;
    }

    modifier only(address who, address alternative) {
        if (msg.sender != who && msg.sender != alternative) revert Unauthorized();
        _;
    }

    function publishCredentialRoot(uint256 root, uint64 version, uint64 expiresAt, uint64 grace)
        external
        only(CREDENTIAL_PUBLISHER, CREDENTIAL_PUBLISHER)
    {
        if (grace > MAX_GRACE) revert GraceTooLong();
        uint256 previous = _credentialRoot;
        if (previous != 0 && grace != 0) {
            _credentials[previous].graceEnd = uint64(block.timestamp) + grace;
        }
        _publishCredential(root, version, expiresAt, previous);
    }

    function publishCredentialRootWithRevocation(
        uint256 root,
        uint64 version,
        uint64 expiresAt,
        bytes32 reason
    ) external only(CREDENTIAL_PUBLISHER, CREDENTIAL_PUBLISHER) {
        if (_credentialVersion != 0) _retireCredentials(_credentialVersion, reason);
        _publishCredential(root, version, expiresAt, _credentialRoot);
    }

    function _publishCredential(uint256 root, uint64 version, uint64 expiresAt, uint256 previous)
        private
    {
        _check(root, _credentials[root], version, _credentialVersion, expiresAt);
        _credentials[root] = Entry(version, expiresAt, 0);
        _credentialRoot = root;
        _credentialVersion = version;
        emit CredentialRootPublished(
            root, version, expiresAt, previous, previous == 0 ? 0 : _acceptedUntil(previous)
        );
    }

    function retireCredentialRootsThrough(uint64 version, bytes32 reason)
        external
        only(CREDENTIAL_PUBLISHER, GUARDIAN)
    {
        if (version > _credentialVersion) revert WrongVersion(_credentialVersion);
        if (version <= _credentialsRetiredThrough) revert NothingToRetire();
        _retireCredentials(version, reason);
    }

    function _retireCredentials(uint64 version, bytes32 reason) private {
        _credentialsRetiredThrough = version;
        emit CredentialRootsRetired(version, reason);
    }

    function publishPolicyRoot(uint256 root, uint64 version, uint64 expiresAt)
        external
        only(POLICY_PUBLISHER, POLICY_PUBLISHER)
    {
        _check(root, _policies[root], version, _policyVersion, expiresAt);
        _policies[root] = Entry(version, expiresAt, 0);
        _policyRoot = root;
        _policyVersion = version;
        emit PolicyRootPublished(root, version, expiresAt);
    }

    function retirePolicyRoot(uint64 version, bytes32 reason)
        external
        only(POLICY_PUBLISHER, GUARDIAN)
    {
        if (version != _policyVersion) revert WrongVersion(_policyVersion);
        if (version <= _policiesRetiredThrough) revert NothingToRetire();
        _policiesRetiredThrough = version;
        emit PolicyRootRetired(_policyRoot, version, reason);
    }

    function _check(
        uint256 root,
        Entry storage used,
        uint64 version,
        uint64 current,
        uint64 expiresAt
    ) private view {
        if (root == 0 || root >= FIELD) revert InvalidRoot();
        if (used.version != 0) revert RootAlreadyUsed();
        if (version != current + 1) revert WrongVersion(current + 1);
        if (expiresAt <= block.timestamp) revert InvalidExpiry();
    }

    function _acceptedUntil(uint256 root) private view returns (uint64) {
        Entry storage e = _credentials[root];
        if (e.version == 0 || e.version <= _credentialsRetiredThrough) return 0;
        if (e.version == _credentialVersion) return e.expiresAt;
        return e.graceEnd < e.expiresAt ? e.graceEnd : e.expiresAt;
    }

    function credentialRootAcceptedUntil(uint256 root) external view returns (uint64) {
        return _acceptedUntil(root);
    }

    function isPolicyAuthorized(uint256 root, uint64 version) external view returns (bool) {
        return version != 0 && root == _policyRoot && version == _policyVersion
            && version > _policiesRetiredThrough && block.timestamp <= _policies[root].expiresAt;
    }

    function currentCredentialRoot() external view returns (uint256, uint64, uint64) {
        return (_credentialRoot, _credentialVersion, _credentials[_credentialRoot].expiresAt);
    }

    function currentPolicyRoot() external view returns (uint256, uint64, uint64) {
        return (_policyRoot, _policyVersion, _policies[_policyRoot].expiresAt);
    }
}
