// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Canonical repayment history. Mirrors shared/src/credit/record.ts.

/// @dev Everything here is known to the lending contract when a loan closes.
struct LoanOutcomeV1 {
    uint256 sourceChainId;
    address sourceContract;
    bytes32 loanId;
    bytes32 borrowerCommitment;
    address principalToken;
    uint256 principal; // original principal, atomic units of principalToken
    uint8 outcome; // 1 ON_TIME, 2 LATE, 3 DEFAULT, 4 LIQUIDATED; 0 is invalid
    uint64 dueAt; // 0 if the source has no enforceable due date
    uint64 closedAt;
    uint64 sequence; // 1, 2, 3, ... per borrower, without gaps
}

/// @dev One borrower's complete history, signed by an authorized issuer.
struct RepaymentSnapshotV1 {
    uint256 consumerChainId;
    address consumerContract;
    uint256 sourceChainId;
    address sourceContract;
    bytes32 borrowerCommitment;
    uint64 snapshotVersion;
    uint64 policyVersion;
    uint64 recordCount;
    bytes32 historyHead;
    bytes32 recordsDigest;
    uint64 finalizedBlockNumber;
    bytes32 finalizedBlockHash;
    uint64 issuedAt;
}

library RepaymentRecordV1Lib {
    error InvalidOutcome();
    error InconsistentOutcome();

    uint8 internal constant ON_TIME = 1;
    uint8 internal constant LATE = 2;
    uint8 internal constant DEFAULT = 3;
    uint8 internal constant LIQUIDATED = 4;

    bytes32 internal constant OUTCOME_TYPEHASH = keccak256(
        "ZWALoanOutcomeV1(uint256 sourceChainId,address sourceContract,bytes32 loanId,bytes32 borrowerCommitment,address principalToken,uint256 principal,uint8 outcome,uint64 dueAt,uint64 closedAt,uint64 sequence)"
    );
    bytes32 internal constant HEAD_TYPEHASH =
        keccak256("ZWAHistoryHeadV1(bytes32 previousHead,bytes32 outcomeDigest)");
    bytes32 internal constant RECORD_TYPEHASH = keccak256(
        "ZWARepaymentRecordV1(bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 recordVersion,uint64 policyVersion)"
    );
    bytes32 internal constant SNAPSHOT_TYPEHASH = keccak256(
        "ZWARepaymentSnapshotV1(uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,uint64 issuedAt)"
    );

    function outcomeDigest(LoanOutcomeV1 memory o) internal pure returns (bytes32) {
        if (o.outcome < ON_TIME || o.outcome > LIQUIDATED) revert InvalidOutcome();
        if (o.outcome == ON_TIME && (o.dueAt == 0 || o.closedAt > o.dueAt)) {
            revert InconsistentOutcome();
        }
        if (o.outcome == LATE && (o.dueAt == 0 || o.closedAt <= o.dueAt)) {
            revert InconsistentOutcome();
        }
        return keccak256(abi.encode(OUTCOME_TYPEHASH, o));
    }

    /// @notice The lending contract stores this per borrower, once per terminal loan.
    function nextHead(bytes32 previousHead, bytes32 outcomeDigest_)
        internal
        pure
        returns (bytes32)
    {
        return keccak256(abi.encode(HEAD_TYPEHASH, previousHead, outcomeDigest_));
    }

    function recordDigest(
        bytes32 outcomeDigest_,
        uint64 blockNumber,
        bytes32 blockHash,
        bytes32 transactionHash,
        uint32 logIndex,
        uint64 recordVersion,
        uint64 policyVersion
    ) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(
                RECORD_TYPEHASH,
                outcomeDigest_,
                blockNumber,
                blockHash,
                transactionHash,
                logIndex,
                recordVersion,
                policyVersion
            )
        );
    }

    /// @notice The exact 32 bytes an issuer signs, with no additional prefix.
    function snapshotDigest(RepaymentSnapshotV1 memory s) internal pure returns (bytes32) {
        return keccak256(abi.encode(SNAPSHOT_TYPEHASH, s));
    }
}

/// @notice Source of truth for terminal loans. Implemented by Vikram (V09).
interface ILoanOutcomeSourceV1 {
    /// @dev Emitted exactly once per loan, only when it becomes terminal.
    event LoanOutcomeRecorded(
        bytes32 indexed borrowerCommitment,
        bytes32 indexed loanId,
        uint64 indexed sequence,
        LoanOutcomeV1 outcome,
        bytes32 newHistoryHead
    );

    /// @notice Completeness anchor. An issuer's snapshot must match both values.
    function loanHistory(bytes32 borrowerCommitment)
        external
        view
        returns (uint64 count, bytes32 head);
}
