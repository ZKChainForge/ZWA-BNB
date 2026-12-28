// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {LoanTermsV2, LoanV2Lib} from "@zwa/shared/LoanV2.sol";
import {IBorrowerRegistryV2, ILoanOutcomeSourceV2} from "@zwa/shared/ICreditSourcesV2.sol";
import {BorrowerRegistryConformance} from "./suites/BorrowerRegistryConformance.sol";
import {LoanOutcomeSourceConformance} from "./suites/LoanOutcomeSourceConformance.sol";
import {TestBorrowerRegistry, TestLoanBook} from "./reference/TestCreditSources.sol";

// Both suites run against test-only reference contracts, to show that the rules can
// be met together.

contract TestBorrowerRegistryConformanceTest is BorrowerRegistryConformance {
    function _deploy(address authority_) internal override returns (IBorrowerRegistryV2) {
        return new TestBorrowerRegistry(authority_);
    }
}

contract TestLoanBookConformanceTest is LoanOutcomeSourceConformance {
    function _deploy(address authority_) internal override returns (IBorrowerRegistryV2) {
        return new TestBorrowerRegistry(authority_);
    }

    function _deploySource(address corrector_) internal override returns (ILoanOutcomeSourceV2) {
        return new TestLoanBook(registry, corrector_);
    }

    function _open(address borrower, uint64 dueAt, bool supported)
        internal
        override
        returns (bytes32)
    {
        LoanTermsV2 memory t;
        t.offerId = keccak256("offer");
        t.marketId = keccak256("market");
        // Lies about identity: the contract must overwrite them.
        t.borrower = address(0xBAD);
        t.borrowerCommitment = BOB;
        t.collateralToken = address(0xC0);
        t.collateralAmount = 1 ether;
        t.loanToken = supported ? address(0xA1) : address(0xA9);
        t.loanTokenDecimals = supported ? 18 : 6;
        t.principal = supported ? 100 ether : 100e6;
        t.protocolFeeBps = 50;
        t.deadlineKind = dueAt == 0 ? 0 : 1;
        t.dueAt = dueAt;
        t.offerExpiry = T0 + 1 hours;
        vm.prank(borrower);
        return TestLoanBook(address(source)).open(t);
    }

    function _repay(bytes32 loanId) internal override {
        TestLoanBook(address(source)).repay(loanId);
    }

    function _liquidate(bytes32 loanId) internal override {
        TestLoanBook(address(source)).closeAdversely(loanId, LoanV2Lib.LIQUIDATED, "event");
    }

    function _default(bytes32 loanId) internal override {
        TestLoanBook(address(source)).closeAdversely(loanId, LoanV2Lib.DEFAULT, "state");
    }
}
