// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Loan terms and terminal outcomes, version 2. PROVISIONAL until V01.
///         Mirrors shared/src/credit/loan.ts, including every rejection.

struct LoanTermsV2 {
    uint256 chainId;
    address lender; // ZWA lending contract executing the loan
    bytes32 offerId;
    bytes32 marketId;
    address borrower; // makes a result unusable by anyone else
    bytes32 borrowerCommitment; // from the borrower registry; 0 if not enrolled
    address collateralToken;
    uint256 collateralAmount;
    address loanToken;
    uint8 loanTokenDecimals;
    uint256 principal; // debt at opening; the fee comes out of the disbursement
    uint16 protocolFeeBps; // standard ZWA fee unless validly waived
    uint8 deadlineKind; // 0 NONE, 1 ZWA_POLICY, 2 MARKET_MATURITY
    uint64 dueAt; // 0 exactly when deadlineKind is NONE
    uint64 offerExpiry; // last second at which the loan may open
}

/// @dev Everything here is known to the lending contract when a loan closes.
struct LoanOutcomeV2 {
    uint256 sourceChainId;
    address sourceContract;
    bytes32 loanId;
    bytes32 borrowerCommitment;
    bytes32 loanTermsHash; // terms fixed before opening, including the deadline
    address principalToken;
    uint8 principalDecimals;
    uint256 principal; // original principal, atomic units of principalToken
    uint8 outcome; // 1 ON_TIME, 2 LATE, 3 DEFAULT, 4 LIQUIDATED, 5 REPAID_NO_DEADLINE
    uint8 deadlineKind;
    uint64 openedAt;
    uint64 dueAt;
    uint64 closedAt;
    bytes32 evidenceHash; // market state or event behind a default or liquidation
    uint64 sequence; // 1, 2, 3, ... per borrower, without gaps, corrections included
    uint64 recordVersion; // 1, then +1 per correction
    bytes32 supersedes; // digest of the corrected record; 0 exactly when version is 1
}

library LoanV2Lib {
    error InvalidChainId();
    error InvalidLender();
    error InvalidOfferId();
    error InvalidMarketId();
    error InvalidBorrower();
    error InvalidToken();
    error InvalidCollateral();
    error IdenticalTokens();
    error InvalidDecimals();
    error InvalidPrincipal();
    error InvalidFeeBps();
    error InvalidDeadline();
    error InvalidExpiry();
    error InvalidSource();
    error InvalidLoanId();
    error InvalidLoanTermsHash();
    error InvalidPrincipalToken();
    error InvalidOutcome();
    error InvalidOpenedAt();
    error InvalidClosedAt();
    error InconsistentOutcome();
    error InvalidEvidence();
    error InvalidSequence();
    error InvalidRecordVersion();
    error TermsMismatch();
    error InvalidCorrection();

    uint8 internal constant ON_TIME = 1;
    uint8 internal constant LATE = 2;
    uint8 internal constant DEFAULT = 3;
    uint8 internal constant LIQUIDATED = 4;
    uint8 internal constant REPAID_NO_DEADLINE = 5;

    uint8 internal constant DEADLINE_NONE = 0;
    uint8 internal constant DEADLINE_ZWA_POLICY = 1;
    uint8 internal constant DEADLINE_MARKET_MATURITY = 2;

    uint8 internal constant MAX_DECIMALS = 30;
    uint256 internal constant MAX_AMOUNT = type(uint128).max;

    bytes32 internal constant TERMS_TYPEHASH = keccak256(
        "ZWALoanTermsV2(uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,bytes32 borrowerCommitment,address collateralToken,uint256 collateralAmount,address loanToken,uint8 loanTokenDecimals,uint256 principal,uint16 protocolFeeBps,uint8 deadlineKind,uint64 dueAt,uint64 offerExpiry)"
    );
    bytes32 internal constant OUTCOME_TYPEHASH = keccak256(
        "ZWALoanOutcomeV2(uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,bytes32 loanTermsHash,address principalToken,uint8 principalDecimals,uint256 principal,uint8 outcome,uint8 deadlineKind,uint64 openedAt,uint64 dueAt,uint64 closedAt,bytes32 evidenceHash,uint64 sequence,uint64 recordVersion,bytes32 supersedes)"
    );
    bytes32 internal constant HEAD_TYPEHASH =
        keccak256("ZWAHistoryHeadV2(bytes32 previousHead,bytes32 outcomeDigest)");

    /// @notice Validate at opening. Terms that pass can always be closed later.
    function validateTerms(LoanTermsV2 memory t) internal pure {
        if (t.chainId == 0) revert InvalidChainId();
        if (t.lender == address(0)) revert InvalidLender();
        if (t.offerId == 0) revert InvalidOfferId();
        if (t.marketId == 0) revert InvalidMarketId();
        if (t.borrower == address(0)) revert InvalidBorrower();
        if (t.collateralToken == address(0)) revert InvalidToken();
        if (t.collateralAmount == 0 || t.collateralAmount > MAX_AMOUNT) revert InvalidCollateral();
        if (t.loanToken == address(0)) revert InvalidToken();
        if (t.loanTokenDecimals > MAX_DECIMALS) revert InvalidDecimals();
        if (t.principal == 0 || t.principal > MAX_AMOUNT) revert InvalidPrincipal();
        if (t.protocolFeeBps > 10_000) revert InvalidFeeBps();
        if (t.deadlineKind > DEADLINE_MARKET_MATURITY) revert InvalidDeadline();
        if (t.offerExpiry == 0) revert InvalidExpiry();
        if (t.collateralToken == t.loanToken) revert IdenticalTokens();
        if ((t.deadlineKind == DEADLINE_NONE) != (t.dueAt == 0)) revert InvalidDeadline();
        // A loan opens no later than offerExpiry, so every deadline follows the opening.
        if (t.dueAt != 0 && t.dueAt <= t.offerExpiry) revert InvalidDeadline();
    }

    function termsHash(LoanTermsV2 memory t) internal pure returns (bytes32) {
        validateTerms(t);
        return keccak256(abi.encode(TERMS_TYPEHASH, t));
    }

    /// @notice The one correct outcome of a full repayment.
    function classifyRepayment(uint64 dueAt, uint64 closedAt) internal pure returns (uint8) {
        if (dueAt == 0) return REPAID_NO_DEADLINE;
        return closedAt <= dueAt ? ON_TIME : LATE;
    }

    function validateOutcome(LoanOutcomeV2 memory o) internal pure {
        if (o.sourceChainId == 0 || o.sourceContract == address(0)) revert InvalidSource();
        if (o.loanId == 0) revert InvalidLoanId();
        if (o.borrowerCommitment == 0) revert InvalidBorrower();
        if (o.loanTermsHash == 0) revert InvalidLoanTermsHash();
        if (o.principalToken == address(0)) revert InvalidPrincipalToken();
        if (o.principalDecimals > MAX_DECIMALS) revert InvalidDecimals();
        if (o.principal == 0 || o.principal > MAX_AMOUNT) revert InvalidPrincipal();
        if (o.deadlineKind > DEADLINE_MARKET_MATURITY) revert InvalidDeadline();
        if (o.openedAt == 0) revert InvalidOpenedAt();
        if (o.sequence == 0) revert InvalidSequence();
        if (o.recordVersion == 0) revert InvalidRecordVersion();
        if (o.outcome < ON_TIME || o.outcome > REPAID_NO_DEADLINE) revert InvalidOutcome();
        if ((o.deadlineKind == DEADLINE_NONE) != (o.dueAt == 0)) revert InvalidDeadline();
        if (o.dueAt != 0 && o.dueAt <= o.openedAt) revert InvalidDeadline();
        if (o.closedAt < o.openedAt) revert InvalidClosedAt();
        bool adverseEvent = o.outcome == DEFAULT || o.outcome == LIQUIDATED;
        if (!adverseEvent && classifyRepayment(o.dueAt, o.closedAt) != o.outcome) {
            revert InconsistentOutcome();
        }
        if (adverseEvent != (o.evidenceHash != 0)) revert InvalidEvidence();
        if ((o.recordVersion == 1) != (o.supersedes == 0)) revert InvalidRecordVersion();
    }

    function outcomeDigest(LoanOutcomeV2 memory o) internal pure returns (bytes32) {
        validateOutcome(o);
        return keccak256(abi.encode(OUTCOME_TYPEHASH, o));
    }

    /// @notice Every fact fixed at opening must come from the stored terms. This
    ///         stops a deadline being added, moved or removed after opening.
    /// @param storedTermsHash what the lending contract saved when the loan opened
    function requireMatchesTerms(
        LoanOutcomeV2 memory o,
        LoanTermsV2 memory t,
        bytes32 storedTermsHash
    ) internal pure {
        validateOutcome(o);
        if (
            storedTermsHash != termsHash(t) || o.loanTermsHash != storedTermsHash
                || o.sourceChainId != t.chainId || o.sourceContract != t.lender
                || o.borrowerCommitment != t.borrowerCommitment || o.principalToken != t.loanToken
                || o.principalDecimals != t.loanTokenDecimals || o.principal != t.principal
                || o.deadlineKind != t.deadlineKind || o.dueAt != t.dueAt
                || o.openedAt > t.offerExpiry
        ) revert TermsMismatch();
    }

    /// @notice A correction is a new record that names the one it replaces. Only
    ///         the outcome, closing time and evidence may differ.
    function requireValidCorrection(LoanOutcomeV2 memory previous, LoanOutcomeV2 memory next)
        internal
        pure
    {
        validateOutcome(next);
        if (
            next.supersedes != outcomeDigest(previous)
                || uint256(next.recordVersion) != uint256(previous.recordVersion) + 1
                || next.sourceChainId != previous.sourceChainId
                || next.sourceContract != previous.sourceContract || next.loanId != previous.loanId
                || next.borrowerCommitment != previous.borrowerCommitment
                || next.loanTermsHash != previous.loanTermsHash
                || next.principalToken != previous.principalToken
                || next.principalDecimals != previous.principalDecimals
                || next.principal != previous.principal
                || next.deadlineKind != previous.deadlineKind || next.openedAt != previous.openedAt
                || next.dueAt != previous.dueAt
        ) revert InvalidCorrection();
    }

    /// @notice The lending contract stores this per borrower, once per record.
    function nextHead(bytes32 previousHead, bytes32 outcomeDigest_)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(HEAD_TYPEHASH, previousHead, outcomeDigest_));
    }
}
