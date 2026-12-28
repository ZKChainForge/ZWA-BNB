// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {LoanOutcomeV2, LoanV2Lib} from "@zwa/shared/LoanV2.sol";
import {ILoanOutcomeSourceV2} from "@zwa/shared/ICreditSourcesV2.sol";
import {BorrowerFixture} from "./BorrowerFixture.sol";

/// @notice Every lending contract must pass this suite. PROVISIONAL until V01 and A02.
///         Vikram (V09): implement the hooks with real loans against a real market.
abstract contract LoanOutcomeSourceConformance is BorrowerFixture {
    ILoanOutcomeSourceV2 internal source;
    address internal corrector = makeAddr("correction authority");
    address internal alice;

    function _deploySource(address corrector_) internal virtual returns (ILoanOutcomeSourceV2);

    /// @param dueAt 0 opens a flexible loan
    /// @param supported false borrows an asset outside the credit policy
    function _open(address borrower, uint64 dueAt, bool supported)
        internal
        virtual
        returns (bytes32 loanId);
    function _repay(bytes32 loanId) internal virtual;
    function _liquidate(bytes32 loanId) internal virtual;
    function _default(bytes32 loanId) internal virtual;

    function setUp() public virtual override {
        super.setUp();
        source = _deploySource(corrector);
        alice = _enroll("alice", ALICE);
    }

    /// @dev Runs a close and returns the one event it must emit.
    function _recorded(function(bytes32) internal close, bytes32 loanId)
        internal
        returns (LoanOutcomeV2 memory outcome, bytes32 head)
    {
        vm.recordLogs();
        close(loanId);
        return _event();
    }

    function _event() internal returns (LoanOutcomeV2 memory outcome, bytes32 head) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 found;
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter != address(source)) continue;
            if (logs[i].topics[0] != ILoanOutcomeSourceV2.LoanOutcomeRecorded.selector) continue;
            (outcome, head) = abi.decode(logs[i].data, (LoanOutcomeV2, bytes32));
            assertEq(logs[i].topics[1], outcome.borrowerCommitment);
            assertEq(logs[i].topics[2], outcome.loanId);
            assertEq(uint256(logs[i].topics[3]), outcome.sequence);
            found++;
        }
        assertEq(found, 1, "exactly one record per closed loan");
    }

    function _assertAppended(LoanOutcomeV2 memory o, bytes32 head, uint64 sequence, bytes32 before)
        internal
        view
    {
        (uint64 count, bytes32 stored) = source.loanHistory(o.borrowerCommitment);
        assertEq(o.sequence, sequence);
        assertEq(count, sequence);
        assertEq(stored, head);
        bytes32 digest = LoanV2Lib.outcomeDigest(o);
        assertEq(head, LoanV2Lib.nextHead(before, digest));
        (bytes32 latest, uint64 version) = source.latestRecord(o.loanId);
        assertEq(latest, digest);
        assertEq(version, o.recordVersion);
        (bytes32 termsHash, uint64 openedAt) = source.openedLoan(o.loanId);
        assertEq(o.loanTermsHash, termsHash);
        assertEq(o.openedAt, openedAt);
    }

    function test_EveryTerminalOutcomeIsRecorded() public {
        uint64 due = T0 + 30 days;
        bytes32[6] memory loans;
        for (uint256 i = 0; i < 6; i++) {
            loans[i] = _open(alice, i == 4 ? 0 : due, i != 5);
        }
        uint8[6] memory expected = [
            LoanV2Lib.ON_TIME,
            LoanV2Lib.LATE,
            LoanV2Lib.DEFAULT,
            LoanV2Lib.LIQUIDATED,
            LoanV2Lib.REPAID_NO_DEADLINE,
            LoanV2Lib.LATE // an unsupported asset is recorded like any other
        ];
        bytes32 head;
        for (uint256 i = 0; i < 6; i++) {
            vm.warp(i == 0 ? due : due + 1);
            bytes32 before = head;
            LoanOutcomeV2 memory o;
            if (i == 2) (o, head) = _recorded(_default, loans[i]);
            else if (i == 3) (o, head) = _recorded(_liquidate, loans[i]);
            else (o, head) = _recorded(_repay, loans[i]);
            assertEq(o.outcome, expected[i]);
            assertEq(o.openedAt, T0);
            assertEq(o.closedAt, block.timestamp);
            assertEq(o.borrowerCommitment, ALICE);
            _assertAppended(o, head, uint64(i + 1), before);
        }
    }

    function test_ALoanIsRecordedOnce() public {
        bytes32 loan = _open(alice, 0, true);
        _repay(loan);
        vm.expectRevert(ILoanOutcomeSourceV2.LoanAlreadyClosed.selector);
        this.repayExternally(loan);
        (uint64 count,) = source.loanHistory(ALICE);
        assertEq(count, 1);
    }

    function repayExternally(bytes32 loan) external {
        _repay(loan);
    }

    function test_AllAccountsOfABorrowerShareOneHistory() public {
        (address second, bytes memory signature) = _consent("alice 2", ALICE, T0 + 60);
        vm.prank(authority);
        registry.linkAccount(second, ALICE, T0 + 60, signature);
        bytes32 a = _open(alice, 0, true);
        bytes32 b = _open(second, 0, true);
        _repay(a);
        _repay(b);
        (uint64 count,) = source.loanHistory(ALICE);
        assertEq(count, 2);
    }

    /// @dev Suspension must not become a way to keep a default off the record.
    function test_SuspendedBorrowersAreStillRecorded() public {
        bytes32 loan = _open(alice, T0 + 1 days, true);
        vm.prank(authority);
        registry.setSuspended(ALICE, true);
        vm.warp(T0 + 2 days);
        _default(loan);
        (uint64 count,) = source.loanHistory(ALICE);
        assertEq(count, 1);
    }

    function test_BorrowersWithoutEnrollmentCanStillBorrowAndRepay() public {
        address stranger = makeAddr("not enrolled");
        _repay(_open(stranger, 0, true));
        (uint64 count, bytes32 head) = source.loanHistory(bytes32(0));
        assertEq(count, 0);
        assertEq(head, bytes32(0));
    }

    function _correction(LoanOutcomeV2 memory previous, uint64 sequence)
        internal
        pure
        returns (LoanOutcomeV2 memory next)
    {
        next = abi.decode(abi.encode(previous), (LoanOutcomeV2));
        next.outcome = LoanV2Lib.LIQUIDATED;
        next.evidenceHash = keccak256("market event");
        next.sequence = sequence;
        next.recordVersion = previous.recordVersion + 1;
        next.supersedes = LoanV2Lib.outcomeDigest(previous);
    }

    function test_CorrectionsAppendAndNeedTheirOwnAuthority() public {
        (LoanOutcomeV2 memory first, bytes32 head) = _recorded(_repay, _open(alice, 0, true));
        LoanOutcomeV2 memory second = _correction(first, 2);
        address[3] memory others = [alice, authority, address(this)];
        for (uint256 i = 0; i < others.length; i++) {
            vm.expectRevert(ILoanOutcomeSourceV2.UnauthorizedCorrection.selector);
            vm.prank(others[i]);
            source.correctOutcome(first, second);
        }
        vm.recordLogs();
        vm.prank(corrector);
        source.correctOutcome(first, second);
        (LoanOutcomeV2 memory stored, bytes32 newHead) = _event();
        _assertAppended(stored, newHead, 2, head);

        // The old version is stale: it can be neither corrected again nor restored.
        LoanOutcomeV2 memory fork = _correction(first, 3);
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        vm.prank(corrector);
        source.correctOutcome(first, fork);
        // A correction cannot skip or repeat a position in the history.
        LoanOutcomeV2 memory gap = _correction(second, 4);
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        vm.prank(corrector);
        source.correctOutcome(second, gap);
    }

    function test_CorrectionsCannotMoveARecordOrInventOne() public {
        (LoanOutcomeV2 memory first,) = _recorded(_repay, _open(alice, 0, true));
        LoanOutcomeV2 memory moved = _correction(first, 2);
        moved.borrowerCommitment = BOB;
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        vm.prank(corrector);
        source.correctOutcome(first, moved);

        LoanOutcomeV2 memory invented = abi.decode(abi.encode(first), (LoanOutcomeV2));
        invented.loanId = keccak256("no such loan");
        LoanOutcomeV2 memory next = _correction(invented, 2);
        vm.expectRevert(ILoanOutcomeSourceV2.UnknownLoan.selector);
        vm.prank(corrector);
        source.correctOutcome(invented, next);
    }
}
