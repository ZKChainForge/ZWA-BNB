// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {
    LoanOutcomeV1,
    RepaymentSnapshotV1,
    RepaymentRecordV1Lib
} from "@zwa/shared/RepaymentRecordV1.sol";
import {
    LoanTermsV1,
    EligibilityResultV1,
    CreditEligibilityV1Lib,
    ICreditEligibilityVerifierV1
} from "@zwa/shared/CreditEligibilityV1.sol";
import {ProtocolFeesV1} from "@zwa/shared/ProtocolFeesV1.sol";
import {IEligibilityVerifierV1} from "@zwa/shared/IEligibilityVerifierV1.sol";
import {IRootRegistryV1} from "@zwa/shared/IRootRegistryV1.sol";

contract CreditHarness {
    function outcomeDigest(LoanOutcomeV1 calldata o) external pure returns (bytes32) {
        return RepaymentRecordV1Lib.outcomeDigest(o);
    }

    function fee(uint256 amount, uint256 bps) external pure returns (uint256) {
        return ProtocolFeesV1.fee(amount, bps);
    }
}

/// @notice Reproduces the shared credit vectors. Akshay and Vikram must keep it passing unmodified.
contract CreditV1ConformanceTest is Test {
    CreditHarness internal h;
    string internal json;

    function setUp() public {
        h = new CreditHarness();
        json = vm.readFile("shared/vectors/credit-v1.json");
    }

    function _u(string memory path) internal view returns (uint256) {
        return vm.parseJsonUint(json, path);
    }

    function _b(string memory path) internal view returns (bytes32) {
        return vm.parseJsonBytes32(json, path);
    }

    function _a(string memory path) internal view returns (address) {
        return vm.parseJsonAddress(json, path);
    }

    function _outcome(uint256 i) internal view returns (LoanOutcomeV1 memory o) {
        string memory p = string.concat(".records[", vm.toString(i), "].record.outcome.");
        o.sourceChainId = _u(string.concat(p, "sourceChainId"));
        o.sourceContract = _a(string.concat(p, "sourceContract"));
        o.loanId = _b(string.concat(p, "loanId"));
        o.borrowerCommitment = _b(string.concat(p, "borrowerCommitment"));
        o.principalToken = _a(string.concat(p, "principalToken"));
        o.principal = _u(string.concat(p, "principal"));
        o.outcome = uint8(_u(string.concat(p, "outcome")));
        o.dueAt = uint64(_u(string.concat(p, "dueAt")));
        o.closedAt = uint64(_u(string.concat(p, "closedAt")));
        o.sequence = uint64(_u(string.concat(p, "sequence")));
    }

    function test_TypeHashes() public view {
        assertEq(RepaymentRecordV1Lib.OUTCOME_TYPEHASH, _b(".typeHashes.loanOutcome"));
        assertEq(RepaymentRecordV1Lib.HEAD_TYPEHASH, _b(".typeHashes.historyHead"));
        assertEq(RepaymentRecordV1Lib.RECORD_TYPEHASH, _b(".typeHashes.repaymentRecord"));
        assertEq(RepaymentRecordV1Lib.SNAPSHOT_TYPEHASH, _b(".typeHashes.repaymentSnapshot"));
        assertEq(CreditEligibilityV1Lib.TERMS_TYPEHASH, _b(".typeHashes.loanTerms"));
        assertEq(CreditEligibilityV1Lib.RESULT_TYPEHASH, _b(".typeHashes.eligibilityResult"));
    }

    function test_OutcomeRecordAndHistoryHeadChain() public view {
        bytes32 head;
        bytes memory digests;
        for (uint256 i = 0; i < 4; i++) {
            string memory p = string.concat(".records[", vm.toString(i), "].");
            bytes32 outcome = h.outcomeDigest(_outcome(i));
            assertEq(outcome, _b(string.concat(p, "outcomeDigest")));
            bytes32 record = RepaymentRecordV1Lib.recordDigest(
                outcome,
                uint64(_u(string.concat(p, "record.blockNumber"))),
                _b(string.concat(p, "record.blockHash")),
                _b(string.concat(p, "record.transactionHash")),
                uint32(_u(string.concat(p, "record.logIndex"))),
                uint64(_u(string.concat(p, "record.recordVersion"))),
                uint64(_u(string.concat(p, "record.policyVersion")))
            );
            assertEq(record, _b(string.concat(p, "recordDigest")));
            head = RepaymentRecordV1Lib.nextHead(head, outcome);
            assertEq(head, _b(string.concat(p, "headAfter")));
            digests = bytes.concat(digests, record);
        }
        assertEq(head, _b(".snapshot.historyHead"));
        assertEq(keccak256(digests), _b(".snapshot.recordsDigest"));
    }

    function test_SnapshotDigestAndIssuerSignature() public {
        RepaymentSnapshotV1 memory s;
        s.consumerChainId = _u(".snapshot.consumerChainId");
        s.consumerContract = _a(".snapshot.consumerContract");
        s.sourceChainId = _u(".snapshot.sourceChainId");
        s.sourceContract = _a(".snapshot.sourceContract");
        s.borrowerCommitment = _b(".snapshot.borrowerCommitment");
        s.snapshotVersion = uint64(_u(".snapshot.snapshotVersion"));
        s.policyVersion = uint64(_u(".snapshot.policyVersion"));
        s.recordCount = uint64(_u(".snapshot.recordCount"));
        s.historyHead = _b(".snapshot.historyHead");
        s.recordsDigest = _b(".snapshot.recordsDigest");
        s.finalizedBlockNumber = uint64(_u(".snapshot.finalizedBlockNumber"));
        s.finalizedBlockHash = _b(".snapshot.finalizedBlockHash");
        s.issuedAt = uint64(_u(".snapshot.issuedAt"));
        bytes32 digest = RepaymentRecordV1Lib.snapshotDigest(s);
        assertEq(digest, _b(".snapshotDigest"));

        // The issuer signs the digest itself, with no prefix. Throwaway test key.
        (address issuer, uint256 key) = makeAddrAndKey("test-only issuer");
        (uint8 v, bytes32 r, bytes32 sig) = vm.sign(key, digest);
        assertEq(ecrecover(digest, v, r, sig), issuer);
    }

    function test_LoanTermsAndEligibilityDigests() public view {
        LoanTermsV1 memory t;
        t.chainId = _u(".terms.chainId");
        t.lender = _a(".terms.lender");
        t.offerId = _b(".terms.offerId");
        t.marketId = _b(".terms.marketId");
        t.borrower = _a(".terms.borrower");
        t.collateralToken = _a(".terms.collateralToken");
        t.collateralAmount = _u(".terms.collateralAmount");
        t.loanToken = _a(".terms.loanToken");
        t.principal = _u(".terms.principal");
        t.protocolFeeBps = uint16(_u(".terms.protocolFeeBps"));
        t.dueAt = uint64(_u(".terms.dueAt"));
        t.offerExpiry = uint64(_u(".terms.offerExpiry"));
        bytes32 termsHash = CreditEligibilityV1Lib.termsHash(t);
        assertEq(termsHash, _b(".termsHash"));

        EligibilityResultV1 memory r;
        r.borrowerCommitment = _b(".result.borrowerCommitment");
        r.offerId = _b(".result.offerId");
        r.loanTermsHash = termsHash;
        r.sourceChainId = _u(".result.sourceChainId");
        r.sourceContract = _a(".result.sourceContract");
        r.sourceRecordVersion = uint64(_u(".result.sourceRecordVersion"));
        r.sourceHistoryHead = _b(".result.sourceHistoryHead");
        r.policyVersion = uint64(_u(".result.policyVersion"));
        r.destinationChainId = _u(".result.destinationChainId");
        r.destinationVerifier = _a(".result.destinationVerifier");
        r.nonce = _b(".result.nonce");
        r.expiry = uint64(_u(".result.expiry"));
        r.eligible = vm.parseJsonBool(json, ".result.eligible");
        bytes32 digest = CreditEligibilityV1Lib.resultDigest(r);
        assertEq(digest, _b(".resultDigest"));

        r.eligible = false;
        assertNotEq(CreditEligibilityV1Lib.resultDigest(r), digest);
    }

    function test_InvalidOutcomesRevert() public {
        LoanOutcomeV1 memory o = _outcome(3);
        o.outcome = 0;
        vm.expectRevert(RepaymentRecordV1Lib.InvalidOutcome.selector);
        h.outcomeDigest(o);
        o.outcome = 5;
        vm.expectRevert(RepaymentRecordV1Lib.InvalidOutcome.selector);
        h.outcomeDigest(o);

        o = _outcome(0); // ON_TIME
        o.closedAt = o.dueAt;
        h.outcomeDigest(o);
        o.closedAt = o.dueAt + 1;
        vm.expectRevert(RepaymentRecordV1Lib.InconsistentOutcome.selector);
        h.outcomeDigest(o);
        o = _outcome(0);
        o.dueAt = 0;
        vm.expectRevert(RepaymentRecordV1Lib.InconsistentOutcome.selector);
        h.outcomeDigest(o);
        o = _outcome(1); // LATE
        o.closedAt = o.dueAt;
        vm.expectRevert(RepaymentRecordV1Lib.InconsistentOutcome.selector);
        h.outcomeDigest(o);
    }

    function test_FeeVectors() public view {
        string memory f = vm.readFile("shared/vectors/fees-v1.json");
        assertEq(ProtocolFeesV1.TRADE_FEE_BPS, vm.parseJsonUint(f, ".tradeFeeBps"));
        assertEq(ProtocolFeesV1.LOAN_FEE_BPS, vm.parseJsonUint(f, ".loanFeeBps"));
        uint256 i;
        for (; vm.keyExistsJson(f, string.concat(".cases[", vm.toString(i), "]")); i++) {
            string memory p = string.concat(".cases[", vm.toString(i), "].");
            uint256 got = h.fee(
                vm.parseJsonUint(f, string.concat(p, "amount")),
                vm.parseJsonUint(f, string.concat(p, "bps"))
            );
            assertEq(got, vm.parseJsonUint(f, string.concat(p, "fee")));
        }
        assertEq(i, 8);
    }

    function test_FeeBoundsRevert() public {
        vm.expectRevert(ProtocolFeesV1.InvalidAmount.selector);
        h.fee(uint256(type(uint128).max) + 1, 50);
        vm.expectRevert(ProtocolFeesV1.InvalidAmount.selector);
        h.fee(type(uint256).max, 50);
        vm.expectRevert(ProtocolFeesV1.InvalidFeeBps.selector);
        h.fee(1, 10_001);
    }

    function testFuzz_FeeNeverExceedsAmountOrOverflows(uint128 amount, uint16 bps) public view {
        bps = uint16(bound(bps, 0, 10_000));
        uint256 got = h.fee(amount, bps);
        assertLe(got, amount);
        assertEq(got, uint256(amount) * bps / 10_000);
    }

    /// @dev Selectors are part of the frozen ABI.
    function test_FrozenSelectors() public pure {
        string memory order =
            "(uint256,address,uint8,address,address,uint256,uint256,uint256,address,address,uint64,bytes32,uint256,uint64)";
        assertEq(
            IEligibilityVerifierV1.verifyEligibility.selector,
            bytes4(keccak256(bytes(string.concat("verifyEligibility(", order, ",uint256,bytes)"))))
        );
        assertEq(
            ICreditEligibilityVerifierV1.verifyResult.selector,
            bytes4(
                keccak256(
                    "verifyResult((bytes32,bytes32,bytes32,uint256,address,uint64,bytes32,uint64,uint256,address,bytes32,uint64,bool),bytes)"
                )
            )
        );
        assertEq(
            IRootRegistryV1.isPolicyAuthorized.selector,
            bytes4(keccak256("isPolicyAuthorized(uint256,uint64)"))
        );
        assertEq(
            IRootRegistryV1.credentialRootAcceptedUntil.selector,
            bytes4(keccak256("credentialRootAcceptedUntil(uint256)"))
        );
    }
}
