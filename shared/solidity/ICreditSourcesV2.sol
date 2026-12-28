// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {LoanOutcomeV2} from "./LoanV2.sol";

/// @notice Who a borrower is, for credit purposes. PROVISIONAL until A02.
/// @dev Specified by Akshay (A02), deployed next to the lending contract.
///      Rules checked by suites/BorrowerRegistryConformance.sol:
///      - Only the enrollment authority enrolls or links. The account itself must
///        also consent, so nobody can attach their loans to someone else.
///      - An account maps to one commitment for ever. A commitment is never
///        deleted, reused or emptied, so enrolling again cannot erase a history.
///      - Suspension stops waivers. It does not hide or restart the history.
///      It cannot tell whether two commitments belong to one person. That check
///      belongs to the enrollment authority and is only as good as its process.
interface IBorrowerRegistryV2 {
    error Unauthorized();
    error InvalidAccount();
    error InvalidCommitment();
    error CommitmentAlreadyEnrolled();
    error UnknownCommitment();
    error AccountAlreadyLinked();
    error InvalidConsent();
    error ConsentExpired();

    event BorrowerEnrolled(bytes32 indexed borrowerCommitment, address indexed account);
    /// @dev Public: it shows that these accounts belong to one borrower.
    event AccountLinked(bytes32 indexed borrowerCommitment, address indexed account);
    event BorrowerSuspended(bytes32 indexed borrowerCommitment, bool suspended);

    /// @notice First account of a new borrower.
    /// @param consent 65-byte signature by `account` over `consentDigest`
    function enroll(
        address account,
        bytes32 borrowerCommitment,
        uint64 consentExpiry,
        bytes calldata consent
    ) external;

    /// @notice Another account of an existing borrower. There is no unlink.
    function linkAccount(
        address account,
        bytes32 borrowerCommitment,
        uint64 consentExpiry,
        bytes calldata consent
    ) external;

    function setSuspended(bytes32 borrowerCommitment, bool suspended) external;

    /// @notice 0 if the account was never enrolled. Never changes once nonzero.
    function commitmentOf(address account) external view returns (bytes32);

    function isActive(bytes32 borrowerCommitment) external view returns (bool);

    /// @notice What the account signs: the EIP-191 personal-message hash of
    ///         keccak256(abi.encode(TYPEHASH, block.chainid, address(this), account,
    ///         borrowerCommitment, consentExpiry)), where TYPEHASH is the hash of
    ///         "ZWABorrowerConsentV2(uint256 chainId,address registry,address account,bytes32 borrowerCommitment,uint64 consentExpiry)".
    /// @dev Externally owned accounts only. Contract wallets are an open point for A02.
    function consentDigest(address account, bytes32 borrowerCommitment, uint64 consentExpiry)
        external
        view
        returns (bytes32);
}

/// @notice Source of truth for terminal loans. Implemented by Vikram (V09). PROVISIONAL.
/// @dev Rules checked by suites/LoanOutcomeSourceConformance.sol:
///      - The commitment is read from the registry when the loan opens and stored
///        in the terms. The caller never supplies it.
///      - Every terminal loan of an enrolled borrower is recorded in the same
///        transaction that closes it, whatever its outcome, asset or size.
///      - A correction appends a record. It never edits or removes one, and only
///        the correction authority may make it.
interface ILoanOutcomeSourceV2 {
    error UnauthorizedCorrection();
    error UnknownLoan();
    error LoanAlreadyClosed();

    /// @dev Emitted once per record, corrections included.
    event LoanOutcomeRecorded(
        bytes32 indexed borrowerCommitment,
        bytes32 indexed loanId,
        uint64 indexed sequence,
        LoanOutcomeV2 outcome,
        bytes32 newHistoryHead
    );

    /// @notice Completeness anchor. An issuer's snapshot must match both values.
    function loanHistory(bytes32 borrowerCommitment)
        external
        view
        returns (uint64 count, bytes32 head);

    /// @notice What was fixed when the loan opened. Never changes.
    function openedLoan(bytes32 loanId) external view returns (bytes32 termsHash, uint64 openedAt);

    /// @notice Current record of a loan: digest 0 and version 0 while it is open.
    function latestRecord(bytes32 loanId)
        external
        view
        returns (bytes32 outcomeDigest, uint64 recordVersion);

    /// @param previous the current record, checked against latestRecord
    /// @param corrected must satisfy LoanV2Lib.requireValidCorrection
    function correctOutcome(LoanOutcomeV2 calldata previous, LoanOutcomeV2 calldata corrected)
        external;
}

/// @notice The attestation a credit contract last accepted. Implemented by Akshay. PROVISIONAL.
/// @dev Gives the lending contract the two values it could not read before.
interface ICreditSnapshotSourceV2 {
    event SnapshotAccepted(
        bytes32 indexed borrowerCommitment,
        uint64 indexed snapshotVersion,
        bytes32 attestationDigest,
        address indexed issuer
    );

    function latestSnapshot(bytes32 borrowerCommitment)
        external
        view
        returns (uint64 snapshotVersion, bytes32 attestationDigest);
}
