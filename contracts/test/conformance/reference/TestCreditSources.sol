// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {LoanTermsV2, LoanOutcomeV2, LoanV2Lib} from "@zwa/shared/LoanV2.sol";
import {IBorrowerRegistryV2, ILoanOutcomeSourceV2} from "@zwa/shared/ICreditSourcesV2.sol";

/// @notice TEST ONLY. Shows that the registry rules can be met together. It is not
///         the A02 contract and must never be deployed.
contract TestBorrowerRegistry is IBorrowerRegistryV2 {
    bytes32 private constant CONSENT_TYPEHASH = keccak256(
        "ZWABorrowerConsentV2(uint256 chainId,address registry,address account,bytes32 borrowerCommitment,uint64 consentExpiry)"
    );
    address public immutable AUTHORITY;
    mapping(address => bytes32) public commitmentOf;
    mapping(bytes32 => bool) private _enrolled;
    mapping(bytes32 => bool) private _suspended;

    constructor(address authority) {
        AUTHORITY = authority;
    }

    function enroll(address account, bytes32 commitment, uint64 expiry, bytes calldata consent)
        external
    {
        if (msg.sender != AUTHORITY) revert Unauthorized();
        if (commitment == 0) revert InvalidCommitment();
        if (_enrolled[commitment]) revert CommitmentAlreadyEnrolled();
        _enrolled[commitment] = true;
        _link(account, commitment, expiry, consent);
        emit BorrowerEnrolled(commitment, account);
    }

    function linkAccount(address account, bytes32 commitment, uint64 expiry, bytes calldata consent)
        external
    {
        if (msg.sender != AUTHORITY) revert Unauthorized();
        if (!_enrolled[commitment]) revert UnknownCommitment();
        _link(account, commitment, expiry, consent);
        emit AccountLinked(commitment, account);
    }

    function _link(address account, bytes32 commitment, uint64 expiry, bytes calldata consent)
        private
    {
        if (account == address(0)) revert InvalidAccount();
        if (commitmentOf[account] != 0) revert AccountAlreadyLinked();
        if (block.timestamp > expiry) revert ConsentExpired();
        if (consent.length != 65) revert InvalidConsent();
        address signer = ecrecover(
            consentDigest(account, commitment, expiry),
            uint8(consent[64]),
            bytes32(consent[:32]),
            bytes32(consent[32:64])
        );
        if (signer != account) revert InvalidConsent();
        commitmentOf[account] = commitment;
    }

    function setSuspended(bytes32 commitment, bool suspended) external {
        if (msg.sender != AUTHORITY) revert Unauthorized();
        if (!_enrolled[commitment]) revert UnknownCommitment();
        _suspended[commitment] = suspended;
        emit BorrowerSuspended(commitment, suspended);
    }

    function isActive(bytes32 commitment) external view returns (bool) {
        return _enrolled[commitment] && !_suspended[commitment];
    }

    function consentDigest(address account, bytes32 commitment, uint64 expiry)
        public
        view
        returns (bytes32)
    {
        bytes32 inner = keccak256(
            abi.encode(CONSENT_TYPEHASH, block.chainid, address(this), account, commitment, expiry)
        );
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", inner));
    }
}

/// @notice TEST ONLY. Records outcomes. It moves no tokens and is not a lending contract.
contract TestLoanBook is ILoanOutcomeSourceV2 {
    struct Loan {
        LoanTermsV2 terms;
        bytes32 termsHash;
        uint64 openedAt;
        bool closed;
        bytes32 digest;
        uint64 recordVersion;
    }

    struct History {
        uint64 count;
        bytes32 head;
    }

    IBorrowerRegistryV2 public immutable REGISTRY;
    address public immutable CORRECTOR;
    mapping(bytes32 loanId => Loan) private _loans;
    mapping(bytes32 commitment => History) public loanHistory;
    uint256 private _nextId;

    constructor(IBorrowerRegistryV2 registry, address corrector) {
        (REGISTRY, CORRECTOR) = (registry, corrector);
    }

    function open(LoanTermsV2 memory t) external returns (bytes32 loanId) {
        // Never taken from the caller.
        t.borrower = msg.sender;
        t.borrowerCommitment = REGISTRY.commitmentOf(msg.sender);
        t.chainId = block.chainid;
        t.lender = address(this);
        require(block.timestamp <= t.offerExpiry, "offer expired");
        loanId = keccak256(abi.encode(address(this), ++_nextId));
        Loan storage loan = _loans[loanId];
        loan.termsHash = LoanV2Lib.termsHash(t);
        loan.terms = t;
        loan.openedAt = uint64(block.timestamp);
    }

    function repay(bytes32 loanId) external {
        _close(loanId, 0, 0);
    }

    /// @dev A real contract derives this from verified market state.
    function closeAdversely(bytes32 loanId, uint8 outcome, bytes32 evidence) external {
        _close(loanId, outcome, evidence);
    }

    function _close(bytes32 loanId, uint8 adverse, bytes32 evidence) private {
        Loan storage loan = _loans[loanId];
        if (loan.openedAt == 0) revert UnknownLoan();
        if (loan.closed) revert LoanAlreadyClosed();
        loan.closed = true;
        LoanTermsV2 memory t = loan.terms;
        if (t.borrowerCommitment == 0) return; // not enrolled: no credit history to extend
        uint64 closedAt = uint64(block.timestamp);
        LoanOutcomeV2 memory o = LoanOutcomeV2({
            sourceChainId: t.chainId,
            sourceContract: t.lender,
            loanId: loanId,
            borrowerCommitment: t.borrowerCommitment,
            loanTermsHash: loan.termsHash,
            principalToken: t.loanToken,
            principalDecimals: t.loanTokenDecimals,
            principal: t.principal,
            outcome: adverse == 0 ? LoanV2Lib.classifyRepayment(t.dueAt, closedAt) : adverse,
            deadlineKind: t.deadlineKind,
            openedAt: loan.openedAt,
            dueAt: t.dueAt,
            closedAt: closedAt,
            evidenceHash: evidence,
            sequence: loanHistory[t.borrowerCommitment].count + 1,
            recordVersion: 1,
            supersedes: 0
        });
        LoanV2Lib.requireMatchesTerms(o, t, loan.termsHash);
        _append(loan, o);
    }

    function correctOutcome(LoanOutcomeV2 calldata previous, LoanOutcomeV2 calldata corrected)
        external
    {
        if (msg.sender != CORRECTOR) revert UnauthorizedCorrection();
        Loan storage loan = _loans[previous.loanId];
        if (loan.recordVersion == 0) revert UnknownLoan();
        LoanV2Lib.requireValidCorrection(previous, corrected);
        if (
            corrected.supersedes != loan.digest
                || corrected.sequence != loanHistory[corrected.borrowerCommitment].count + 1
        ) revert LoanV2Lib.InvalidCorrection();
        _append(loan, corrected);
    }

    function _append(Loan storage loan, LoanOutcomeV2 memory o) private {
        History storage history = loanHistory[o.borrowerCommitment];
        loan.digest = LoanV2Lib.outcomeDigest(o);
        loan.recordVersion = o.recordVersion;
        history.count = o.sequence;
        history.head = LoanV2Lib.nextHead(history.head, loan.digest);
        emit LoanOutcomeRecorded(o.borrowerCommitment, o.loanId, o.sequence, o, history.head);
    }

    function openedLoan(bytes32 loanId) external view returns (bytes32, uint64) {
        return (_loans[loanId].termsHash, _loans[loanId].openedAt);
    }

    function latestRecord(bytes32 loanId) external view returns (bytes32, uint64) {
        return (_loans[loanId].digest, _loans[loanId].recordVersion);
    }
}
