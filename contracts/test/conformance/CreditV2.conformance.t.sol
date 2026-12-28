// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {LoanTermsV2, LoanOutcomeV2, LoanV2Lib} from "@zwa/shared/LoanV2.sol";
import {
    EncryptionDomainV2,
    RepaymentSnapshotV2,
    CreditSnapshotV2Lib
} from "@zwa/shared/CreditSnapshotV2.sol";
import {
    EligibilityResultV2,
    CreditEligibilityV2Lib,
    ICreditEligibilityVerifierV2
} from "@zwa/shared/CreditEligibilityV2.sol";

contract CreditV2Harness {
    function termsHash(LoanTermsV2 calldata t) external pure returns (bytes32) {
        return LoanV2Lib.termsHash(t);
    }

    function outcomeDigest(LoanOutcomeV2 calldata o) external pure returns (bytes32) {
        return LoanV2Lib.outcomeDigest(o);
    }

    function requireMatchesTerms(LoanOutcomeV2 calldata o, LoanTermsV2 calldata t, bytes32 stored)
        external
        pure
    {
        LoanV2Lib.requireMatchesTerms(o, t, stored);
    }

    function requireValidCorrection(LoanOutcomeV2 calldata a, LoanOutcomeV2 calldata b)
        external
        pure
    {
        LoanV2Lib.requireValidCorrection(a, b);
    }

    function snapshotDigest(RepaymentSnapshotV2 calldata s) external pure returns (bytes32) {
        return CreditSnapshotV2Lib.snapshotDigest(s);
    }

    function domainDigest(EncryptionDomainV2 calldata d) external pure returns (bytes32) {
        return CreditSnapshotV2Lib.domainDigest(d);
    }

    function inputsDigest(bytes32[] calldata ids) external pure returns (bytes32) {
        return CreditSnapshotV2Lib.inputsDigest(ids);
    }

    function resultDigest(EligibilityResultV2 calldata r) external pure returns (bytes32) {
        return CreditEligibilityV2Lib.resultDigest(r);
    }

    function requireAuthenticated(
        RepaymentSnapshotV2 calldata s,
        bytes calldata signature,
        EncryptionDomainV2 calldata domain,
        bytes32[] calldata ids,
        CreditSnapshotV2Lib.Expected calldata e
    ) external pure returns (bytes32) {
        return CreditSnapshotV2Lib.requireAuthenticated(s, signature, domain, ids, e);
    }
}

/// @notice Reproduces shared/vectors/credit-v2.json and the acceptance sequence.
///         PROVISIONAL with the interfaces it covers.
contract CreditV2ConformanceTest is Test {
    CreditV2Harness internal h;
    string internal json;

    uint256 internal constant RECORDS = 7;
    /// @dev Throwaway test key. Never fund it.
    uint256 internal issuerKey;
    address internal issuer;

    function setUp() public {
        h = new CreditV2Harness();
        json = vm.readFile("shared/vectors/credit-v2.json");
        (issuer, issuerKey) = makeAddrAndKey("test-only issuer");
    }

    // ------------------------------------------------------------- readers

    function _u(string memory path) internal view returns (uint256) {
        return vm.parseJsonUint(json, path);
    }

    function _b(string memory path) internal view returns (bytes32) {
        return vm.parseJsonBytes32(json, path);
    }

    function _a(string memory path) internal view returns (address) {
        return vm.parseJsonAddress(json, path);
    }

    function _item(string memory list, uint256 i, string memory key)
        internal
        pure
        returns (string memory)
    {
        return string.concat(".", list, "[", vm.toString(i), "]", key);
    }

    function _terms(string memory p) internal view returns (LoanTermsV2 memory t) {
        t.chainId = _u(string.concat(p, ".chainId"));
        t.lender = _a(string.concat(p, ".lender"));
        t.offerId = _b(string.concat(p, ".offerId"));
        t.marketId = _b(string.concat(p, ".marketId"));
        t.borrower = _a(string.concat(p, ".borrower"));
        t.borrowerCommitment = _b(string.concat(p, ".borrowerCommitment"));
        t.collateralToken = _a(string.concat(p, ".collateralToken"));
        t.collateralAmount = _u(string.concat(p, ".collateralAmount"));
        t.loanToken = _a(string.concat(p, ".loanToken"));
        t.loanTokenDecimals = uint8(_u(string.concat(p, ".loanTokenDecimals")));
        t.principal = _u(string.concat(p, ".principal"));
        t.protocolFeeBps = uint16(_u(string.concat(p, ".protocolFeeBps")));
        t.deadlineKind = uint8(_u(string.concat(p, ".deadlineKind")));
        t.dueAt = uint64(_u(string.concat(p, ".dueAt")));
        t.offerExpiry = uint64(_u(string.concat(p, ".offerExpiry")));
    }

    function _outcome(string memory p) internal view returns (LoanOutcomeV2 memory o) {
        o.sourceChainId = _u(string.concat(p, ".sourceChainId"));
        o.sourceContract = _a(string.concat(p, ".sourceContract"));
        o.loanId = _b(string.concat(p, ".loanId"));
        o.borrowerCommitment = _b(string.concat(p, ".borrowerCommitment"));
        o.loanTermsHash = _b(string.concat(p, ".loanTermsHash"));
        o.principalToken = _a(string.concat(p, ".principalToken"));
        o.principalDecimals = uint8(_u(string.concat(p, ".principalDecimals")));
        o.principal = _u(string.concat(p, ".principal"));
        o.outcome = uint8(_u(string.concat(p, ".outcome")));
        o.deadlineKind = uint8(_u(string.concat(p, ".deadlineKind")));
        o.openedAt = uint64(_u(string.concat(p, ".openedAt")));
        o.dueAt = uint64(_u(string.concat(p, ".dueAt")));
        o.closedAt = uint64(_u(string.concat(p, ".closedAt")));
        o.evidenceHash = _b(string.concat(p, ".evidenceHash"));
        o.sequence = uint64(_u(string.concat(p, ".sequence")));
        o.recordVersion = uint64(_u(string.concat(p, ".recordVersion")));
        o.supersedes = _b(string.concat(p, ".supersedes"));
    }

    function _record(uint256 i) internal view returns (LoanOutcomeV2 memory) {
        return _outcome(_item("records", i, ".record.outcome"));
    }

    function _snapshot(string memory p) internal view returns (RepaymentSnapshotV2 memory s) {
        s.consumerChainId = _u(string.concat(p, ".consumerChainId"));
        s.consumerContract = _a(string.concat(p, ".consumerContract"));
        s.sourceChainId = _u(string.concat(p, ".sourceChainId"));
        s.sourceContract = _a(string.concat(p, ".sourceContract"));
        s.borrowerCommitment = _b(string.concat(p, ".borrowerCommitment"));
        s.snapshotVersion = uint64(_u(string.concat(p, ".snapshotVersion")));
        s.policyVersion = uint64(_u(string.concat(p, ".policyVersion")));
        s.recordCount = uint64(_u(string.concat(p, ".recordCount")));
        s.historyHead = _b(string.concat(p, ".historyHead"));
        s.recordsDigest = _b(string.concat(p, ".recordsDigest"));
        s.finalizedBlockNumber = uint64(_u(string.concat(p, ".finalizedBlockNumber")));
        s.finalizedBlockHash = _b(string.concat(p, ".finalizedBlockHash"));
        s.issuer = _a(string.concat(p, ".issuer"));
        s.encryptionDomain = _b(string.concat(p, ".encryptionDomain"));
        s.encryptedInputCount = uint64(_u(string.concat(p, ".encryptedInputCount")));
        s.encryptedInputsDigest = _b(string.concat(p, ".encryptedInputsDigest"));
        s.issuedAt = uint64(_u(string.concat(p, ".issuedAt")));
        s.expiresAt = uint64(_u(string.concat(p, ".expiresAt")));
    }

    function _domain() internal view returns (EncryptionDomainV2 memory d) {
        d.scheme = _b(".encryptionDomain.scheme");
        d.hostChainId = _u(".encryptionDomain.hostChainId");
        d.consumerContract = _a(".encryptionDomain.consumerContract");
        d.inputSubmitter = _a(".encryptionDomain.inputSubmitter");
        d.networkContext = _b(".encryptionDomain.networkContext");
        d.inputLayout = _b(".encryptionDomain.inputLayout");
    }

    function _result(string memory p) internal view returns (EligibilityResultV2 memory r) {
        r.borrowerCommitment = _b(string.concat(p, ".borrowerCommitment"));
        r.offerId = _b(string.concat(p, ".offerId"));
        r.loanTermsHash = _b(string.concat(p, ".loanTermsHash"));
        r.sourceChainId = _u(string.concat(p, ".sourceChainId"));
        r.sourceContract = _a(string.concat(p, ".sourceContract"));
        r.snapshotVersion = uint64(_u(string.concat(p, ".snapshotVersion")));
        r.attestationDigest = _b(string.concat(p, ".attestationDigest"));
        r.sourceHistoryHead = _b(string.concat(p, ".sourceHistoryHead"));
        r.policyVersion = uint64(_u(string.concat(p, ".policyVersion")));
        r.destinationChainId = _u(string.concat(p, ".destinationChainId"));
        r.destinationVerifier = _a(string.concat(p, ".destinationVerifier"));
        r.nonce = _b(string.concat(p, ".nonce"));
        r.expiry = uint64(_u(string.concat(p, ".expiry")));
        r.eligible = vm.parseJsonBool(json, string.concat(p, ".eligible"));
    }

    /// @return run false when the ABI type cannot represent the value or the list ended
    function _expectSharedError(string memory list, uint256 i) internal returns (bool run) {
        if (!vm.parseJsonBool(json, _item(list, i, ".solidity"))) return false;
        string memory name = vm.parseJsonString(json, _item(list, i, ".expectedError"));
        vm.expectRevert(bytes4(keccak256(bytes(string.concat(name, "()")))));
        return true;
    }

    function _exists(string memory list, uint256 i) internal view returns (bool) {
        return vm.keyExistsJson(json, _item(list, i, ""));
    }

    // ------------------------------------------------------------- vectors

    function test_TypeHashes() public view {
        assertEq(LoanV2Lib.TERMS_TYPEHASH, _b(".typeHashes.loanTerms"));
        assertEq(LoanV2Lib.OUTCOME_TYPEHASH, _b(".typeHashes.loanOutcome"));
        assertEq(LoanV2Lib.HEAD_TYPEHASH, _b(".typeHashes.historyHead"));
        assertEq(CreditSnapshotV2Lib.RECORD_TYPEHASH, _b(".typeHashes.repaymentRecord"));
        assertEq(CreditSnapshotV2Lib.DOMAIN_TYPEHASH, _b(".typeHashes.encryptionDomain"));
        assertEq(CreditSnapshotV2Lib.SNAPSHOT_TYPEHASH, _b(".typeHashes.repaymentSnapshot"));
        assertEq(CreditEligibilityV2Lib.RESULT_TYPEHASH, _b(".typeHashes.eligibilityResult"));
    }

    function test_LoanTermsDigests() public view {
        assertEq(h.termsHash(_terms(".terms")), _b(".termsHash"));
        assertEq(h.termsHash(_terms(".flexibleTerms")), _b(".flexibleTermsHash"));
    }

    function test_OutcomeRecordAndHistoryHeadChain() public view {
        bytes32 head;
        bytes memory digests;
        for (uint256 i = 0; i < RECORDS; i++) {
            bytes32 outcome = h.outcomeDigest(_record(i));
            assertEq(outcome, _b(_item("records", i, ".outcomeDigest")));
            bytes32 record = CreditSnapshotV2Lib.recordDigest(
                outcome,
                uint64(_u(_item("records", i, ".record.blockNumber"))),
                _b(_item("records", i, ".record.blockHash")),
                _b(_item("records", i, ".record.transactionHash")),
                uint32(_u(_item("records", i, ".record.logIndex"))),
                uint64(_u(_item("records", i, ".record.policyVersion")))
            );
            assertEq(record, _b(_item("records", i, ".recordDigest")));
            head = LoanV2Lib.nextHead(head, outcome);
            assertEq(head, _b(_item("records", i, ".headAfter")));
            digests = bytes.concat(digests, record);
        }
        assertFalse(_exists("records", RECORDS));
        assertEq(head, _b(".snapshot.historyHead"));
        assertEq(keccak256(digests), _b(".snapshot.recordsDigest"));
    }

    function test_SnapshotDomainInputsAndResultDigests() public view {
        assertEq(h.domainDigest(_domain()), _b(".encryptionDomainDigest"));
        assertEq(h.domainDigest(_domain()), _b(".snapshot.encryptionDomain"));
        bytes32[] memory ids = vm.parseJsonBytes32Array(json, ".encryptedInputs");
        assertEq(ids.length, RECORDS);
        assertEq(h.inputsDigest(ids), _b(".snapshot.encryptedInputsDigest"));
        assertEq(h.snapshotDigest(_snapshot(".snapshot")), _b(".snapshotDigest"));
        EligibilityResultV2 memory r = _result(".result");
        assertEq(h.resultDigest(r), _b(".resultDigest"));
        r.eligible = false;
        assertNotEq(h.resultDigest(r), _b(".resultDigest"));
    }

    function test_InvalidTermsRevertWithTheSharedError() public {
        uint256 checked;
        uint256 i;
        for (; _exists("invalidTerms", i); i++) {
            if (!vm.parseJsonBool(json, _item("invalidTerms", i, ".solidity"))) continue;
            LoanTermsV2 memory t = _terms(_item("invalidTerms", i, ".value"));
            _expectSharedError("invalidTerms", i);
            h.termsHash(t);
            checked++;
        }
        assertEq(i, 20);
        assertEq(checked, 19);
    }

    function test_InvalidOutcomesRevertWithTheSharedError() public {
        uint256 checked;
        uint256 i;
        for (; _exists("invalidOutcomes", i); i++) {
            if (!vm.parseJsonBool(json, _item("invalidOutcomes", i, ".solidity"))) continue;
            LoanOutcomeV2 memory o = _outcome(_item("invalidOutcomes", i, ".value"));
            _expectSharedError("invalidOutcomes", i);
            h.outcomeDigest(o);
            checked++;
        }
        assertEq(i, 33);
        assertEq(checked, 32);
    }

    function test_InvalidSnapshotsRevertWithTheSharedError() public {
        uint256 i;
        for (; _exists("invalidSnapshots", i); i++) {
            RepaymentSnapshotV2 memory s = _snapshot(_item("invalidSnapshots", i, ".value"));
            _expectSharedError("invalidSnapshots", i);
            h.snapshotDigest(s);
        }
        assertEq(i, 19);
    }

    function test_InvalidResultsRevertWithTheSharedError() public {
        uint256 i;
        for (; _exists("invalidResults", i); i++) {
            EligibilityResultV2 memory r = _result(_item("invalidResults", i, ".value"));
            _expectSharedError("invalidResults", i);
            h.resultDigest(r);
        }
        assertEq(i, 13);
    }

    /// @dev 900 combinations around every boundary. TypeScript wrote the verdicts.
    function test_OutcomeRulesAgreeWithTypeScript() public {
        string[] memory errors = vm.parseJsonStringArray(json, ".outcomeMatrix.errors");
        uint256[] memory outcome = vm.parseJsonUintArray(json, ".outcomeMatrix.outcome");
        uint256[] memory kind = vm.parseJsonUintArray(json, ".outcomeMatrix.deadlineKind");
        uint256[] memory openedAt = vm.parseJsonUintArray(json, ".outcomeMatrix.openedAt");
        uint256[] memory dueAt = vm.parseJsonUintArray(json, ".outcomeMatrix.dueAt");
        uint256[] memory closedAt = vm.parseJsonUintArray(json, ".outcomeMatrix.closedAt");
        uint256[] memory evidence = vm.parseJsonUintArray(json, ".outcomeMatrix.evidence");
        uint256[] memory superseding = vm.parseJsonUintArray(json, ".outcomeMatrix.superseding");
        uint256[] memory verdict = vm.parseJsonUintArray(json, ".outcomeMatrix.verdict");
        assertEq(verdict.length, 900);
        LoanOutcomeV2 memory o = _record(0);
        uint256 accepted;
        for (uint256 i = 0; i < verdict.length; i++) {
            o.outcome = uint8(outcome[i]);
            o.deadlineKind = uint8(kind[i]);
            o.openedAt = uint64(openedAt[i]);
            o.dueAt = uint64(dueAt[i]);
            o.closedAt = uint64(closedAt[i]);
            o.evidenceHash =
                evidence[i] == 0 ? bytes32(0) : keccak256("zwa-fixture-matrix-evidence");
            o.supersedes =
                superseding[i] == 0 ? bytes32(0) : keccak256("zwa-fixture-matrix-previous");
            if (verdict[i] == 0) {
                accepted++;
            } else {
                vm.expectRevert(bytes4(keccak256(bytes(string.concat(errors[verdict[i]], "()")))));
            }
            h.outcomeDigest(o);
        }
        assertEq(accepted, 27);
    }

    // ----------------------------------------------------- loans and terms

    /// @dev Terms and the outcome they allow at a given closing time.
    function _closed(LoanTermsV2 memory t, uint64 openedAt, uint64 closedAt)
        internal
        pure
        returns (LoanOutcomeV2 memory o)
    {
        o.sourceChainId = t.chainId;
        o.sourceContract = t.lender;
        o.loanId = bytes32(uint256(1));
        o.borrowerCommitment = t.borrowerCommitment;
        o.loanTermsHash = LoanV2Lib.termsHash(t);
        o.principalToken = t.loanToken;
        o.principalDecimals = t.loanTokenDecimals;
        o.principal = t.principal;
        o.outcome = LoanV2Lib.classifyRepayment(t.dueAt, closedAt);
        o.deadlineKind = t.deadlineKind;
        o.openedAt = openedAt;
        o.dueAt = t.dueAt;
        o.closedAt = closedAt;
        o.sequence = 1;
        o.recordVersion = 1;
    }

    function test_DeadlineBoundaryAndFlexibleLoans() public view {
        LoanTermsV2 memory t = _terms(".terms");
        bytes32 stored = h.termsHash(t);
        LoanOutcomeV2 memory o = _closed(t, t.offerExpiry, t.dueAt);
        assertEq(o.outcome, LoanV2Lib.ON_TIME);
        h.requireMatchesTerms(o, t, stored);
        o = _closed(t, t.offerExpiry, t.dueAt + 1);
        assertEq(o.outcome, LoanV2Lib.LATE);
        h.requireMatchesTerms(o, t, stored);

        t = _terms(".flexibleTerms");
        o = _closed(t, 1, type(uint64).max);
        assertEq(o.outcome, LoanV2Lib.REPAID_NO_DEADLINE);
        h.requireMatchesTerms(o, t, h.termsHash(t));
    }

    function test_FactsFixedAtOpeningCannotChange() public {
        LoanTermsV2 memory t = _terms(".terms");
        bytes32 stored = h.termsHash(t);
        LoanOutcomeV2 memory good = _closed(t, 1_790_000_000, t.dueAt + 1);

        // A later deadline, chosen after the fact, would turn LATE into ON_TIME.
        LoanTermsV2 memory moved = _terms(".terms");
        moved.dueAt += 1 days;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(_closed(moved, 1_790_000_000, t.dueAt + 1), moved, stored);
        LoanOutcomeV2 memory o = _copy(good);
        o.dueAt += 1 days;
        o.outcome = LoanV2Lib.ON_TIME;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);

        // Removing it would hide the late repayment.
        o = _copy(good);
        o.deadlineKind = 0;
        o.dueAt = 0;
        o.outcome = LoanV2Lib.REPAID_NO_DEADLINE;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);

        // Changing its kind, the principal or the opening window.
        o = _copy(good);
        o.deadlineKind = 2;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);
        o = _copy(good);
        o.principal += 1;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);
        o = _copy(good);
        o.principalDecimals = 6;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);
        o = _copy(good);
        o.borrowerCommitment = bytes32(uint256(2));
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);
        o = _copy(good);
        o.openedAt = t.offerExpiry + 1;
        vm.expectRevert(LoanV2Lib.TermsMismatch.selector);
        h.requireMatchesTerms(o, t, stored);
        h.requireMatchesTerms(good, t, stored);
    }

    function _copy(LoanOutcomeV2 memory o) internal pure returns (LoanOutcomeV2 memory) {
        return abi.decode(abi.encode(o), (LoanOutcomeV2));
    }

    /// @dev If this could fail, a borrower could be stopped from repaying.
    function testFuzz_ValidTermsCanAlwaysBeClosed(
        uint64 offerExpiry,
        uint64 dueAt,
        uint64 openedAt,
        uint64 closedAt,
        uint8 kind,
        uint128 principal,
        uint8 decimals
    ) public view {
        LoanTermsV2 memory t = _terms(".terms");
        t.deadlineKind = uint8(bound(kind, 0, 2));
        t.offerExpiry = uint64(bound(offerExpiry, 1, type(uint64).max - 1));
        t.dueAt =
            t.deadlineKind == 0 ? 0 : uint64(bound(dueAt, t.offerExpiry + 1, type(uint64).max));
        t.principal = bound(principal, 1, type(uint128).max);
        t.loanTokenDecimals = uint8(bound(decimals, 0, 30));
        openedAt = uint64(bound(openedAt, 1, t.offerExpiry));
        closedAt = uint64(bound(closedAt, openedAt, type(uint64).max));
        LoanOutcomeV2 memory o = _closed(t, openedAt, closedAt);
        h.requireMatchesTerms(o, t, h.termsHash(t));
        o.outcome = LoanV2Lib.LIQUIDATED;
        o.evidenceHash = bytes32(uint256(1));
        h.requireMatchesTerms(o, t, h.termsHash(t));
    }

    function test_CorrectionRules() public {
        LoanOutcomeV2 memory late = _record(1);
        LoanOutcomeV2 memory fixedRecord = _record(6);
        h.requireValidCorrection(late, fixedRecord);

        LoanOutcomeV2 memory bad = _copy(fixedRecord);
        bad.loanId = bytes32(uint256(9));
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        h.requireValidCorrection(late, bad);
        bad = _copy(fixedRecord);
        bad.borrowerCommitment = bytes32(uint256(9));
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        h.requireValidCorrection(late, bad);
        bad = _copy(fixedRecord);
        bad.dueAt += 1;
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        h.requireValidCorrection(late, bad);
        bad = _copy(fixedRecord);
        bad.principal += 1;
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        h.requireValidCorrection(late, bad);
        bad = _copy(fixedRecord);
        bad.recordVersion = 3;
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        h.requireValidCorrection(late, bad);
        // Correcting a record that is not the one named.
        vm.expectRevert(LoanV2Lib.InvalidCorrection.selector);
        h.requireValidCorrection(_record(0), fixedRecord);
    }

    // ------------------------------------------------- acceptance sequence

    struct Submission {
        RepaymentSnapshotV2 s;
        EncryptionDomainV2 d;
        bytes32[] ids;
        CreditSnapshotV2Lib.Expected e;
    }

    function _submission() internal view returns (Submission memory x) {
        x.s = _snapshot(".snapshot");
        x.s.issuer = issuer;
        x.d = _domain();
        x.ids = vm.parseJsonBytes32Array(json, ".encryptedInputs");
        x.e = CreditSnapshotV2Lib.Expected({
            timestamp: x.s.issuedAt,
            issuerAuthorized: true,
            sourceApproved: true,
            borrowerCommitment: x.s.borrowerCommitment,
            sourceCount: x.s.recordCount,
            sourceHead: x.s.historyHead,
            sourceFinalizedBlock: x.s.finalizedBlockNumber,
            consumerChainId: x.s.consumerChainId,
            consumerContract: x.s.consumerContract,
            encryptionDomain: x.s.encryptionDomain,
            policyVersion: x.s.policyVersion,
            lastSnapshotVersion: x.s.snapshotVersion - 1
        });
    }

    function _sign(RepaymentSnapshotV2 memory s, uint256 key) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 sig) = vm.sign(key, h.snapshotDigest(s));
        return abi.encodePacked(r, sig, v);
    }

    function _reject(Submission memory x, bytes4 selector) internal {
        bytes memory signature = _sign(x.s, issuerKey);
        vm.expectRevert(selector);
        h.requireAuthenticated(x.s, signature, x.d, x.ids, x.e);
    }

    function test_AuthenticSubmissionIsAccepted() public view {
        Submission memory x = _submission();
        bytes memory signature = _sign(x.s, issuerKey);
        assertEq(h.requireAuthenticated(x.s, signature, x.d, x.ids, x.e), h.snapshotDigest(x.s));
        x.e.timestamp = x.s.expiresAt; // inclusive
        h.requireAuthenticated(x.s, signature, x.d, x.ids, x.e);
    }

    /// @dev Finding H1. A valid signed history with other ciphertexts attached.
    function test_SubstitutedEncryptedValuesAreRejected() public {
        Submission memory x = _submission();
        bytes32 real = x.ids[3];
        x.ids[3] = keccak256("a ciphertext of a better outcome");
        _reject(x, CreditSnapshotV2Lib.EncryptedInputMismatch.selector);
        // Reordering moves a liquidation onto another record.
        x.ids[3] = x.ids[0];
        x.ids[0] = real;
        _reject(x, CreditSnapshotV2Lib.EncryptedInputMismatch.selector);
        // Leaving one out, repeating one, or sending an uninitialized handle.
        bytes32[] memory fewer = new bytes32[](RECORDS - 1);
        for (uint256 i = 0; i < fewer.length; i++) {
            fewer[i] = _submission().ids[i];
        }
        x = _submission();
        x.ids = fewer;
        _reject(x, CreditSnapshotV2Lib.EncryptedInputMismatch.selector);
        x = _submission();
        x.ids[1] = x.ids[0];
        _reject(x, CreditSnapshotV2Lib.MalformedEncryptedInputs.selector);
        x = _submission();
        x.ids[1] = 0;
        _reject(x, CreditSnapshotV2Lib.MalformedEncryptedInputs.selector);
        // The issuer signed a digest of six values and a count of seven.
        x = _submission();
        x.ids = fewer;
        x.s.encryptedInputsDigest = h.inputsDigest(fewer);
        _reject(x, CreditSnapshotV2Lib.EncryptedInputMismatch.selector);
        // The issuer signed for the wrong number of values altogether.
        x = _submission();
        x.ids = fewer;
        x.s.encryptedInputCount = uint64(fewer.length);
        x.s.encryptedInputsDigest = h.inputsDigest(fewer);
        _reject(x, CreditSnapshotV2Lib.EncryptedInputMismatch.selector);
    }

    function test_IssuerIsAuthenticatedFirst() public {
        Submission memory x = _submission();
        (, uint256 otherKey) = makeAddrAndKey("test-only impostor");
        // Everything else is wrong too: the issuer check must still answer first.
        x.e.sourceCount = 0;
        x.ids[0] = 0;
        bytes memory signature = _sign(x.s, otherKey);
        vm.expectRevert(CreditSnapshotV2Lib.WrongIssuer.selector);
        h.requireAuthenticated(x.s, signature, x.d, x.ids, x.e);

        x = _submission();
        x.e.issuerAuthorized = false;
        x.e.sourceCount = 0;
        _reject(x, CreditSnapshotV2Lib.UnauthorizedIssuer.selector);

        // Editing the snapshot after signing changes the recovered address.
        x = _submission();
        signature = _sign(x.s, issuerKey);
        x.s.encryptedInputsDigest = keccak256("edited");
        vm.expectRevert(CreditSnapshotV2Lib.WrongIssuer.selector);
        h.requireAuthenticated(x.s, signature, x.d, x.ids, x.e);
    }

    function test_MalformedSignaturesAreRejected() public {
        Submission memory x = _submission();
        bytes memory good = _sign(x.s, issuerKey);
        bytes memory short = new bytes(64);
        vm.expectRevert(CreditSnapshotV2Lib.InvalidSignature.selector);
        h.requireAuthenticated(x.s, short, x.d, x.ids, x.e);
        vm.expectRevert(CreditSnapshotV2Lib.InvalidSignature.selector);
        h.requireAuthenticated(x.s, bytes.concat(good, hex"00"), x.d, x.ids, x.e);
        vm.expectRevert(CreditSnapshotV2Lib.InvalidSignature.selector);
        h.requireAuthenticated(x.s, new bytes(65), x.d, x.ids, x.e);

        // The high-s twin of a valid signature recovers the same signer.
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(issuerKey, h.snapshotDigest(x.s));
        uint256 n = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;
        bytes32 high = bytes32(n - uint256(s));
        uint8 flipped = v == 27 ? 28 : 27;
        assertEq(ecrecover(h.snapshotDigest(x.s), flipped, r, high), issuer);
        vm.expectRevert(CreditSnapshotV2Lib.InvalidSignature.selector);
        h.requireAuthenticated(x.s, abi.encodePacked(r, high, flipped), x.d, x.ids, x.e);
    }

    function test_SourceHistoryIsCheckedSecond() public {
        Submission memory x = _submission();
        x.e.sourceApproved = false;
        _reject(x, CreditSnapshotV2Lib.UnapprovedSource.selector);
        x = _submission();
        x.e.borrowerCommitment = keccak256("someone else");
        _reject(x, CreditSnapshotV2Lib.WrongBorrower.selector);
        x = _submission();
        x.e.timestamp = x.s.issuedAt - 1;
        _reject(x, CreditSnapshotV2Lib.AttestationNotYetValid.selector);
        x = _submission();
        x.e.timestamp = uint256(x.s.expiresAt) + 1;
        _reject(x, CreditSnapshotV2Lib.AttestationExpired.selector);
        x = _submission();
        x.e.sourceFinalizedBlock -= 1;
        _reject(x, CreditSnapshotV2Lib.UnfinalizedSnapshot.selector);
        // One more loan closed since: the snapshot leaves it out.
        x = _submission();
        x.e.sourceCount += 1;
        _reject(x, CreditSnapshotV2Lib.IncompleteHistory.selector);
        x = _submission();
        x.e.sourceHead = keccak256("another history of equal length");
        _reject(x, CreditSnapshotV2Lib.HistoryHeadMismatch.selector);
    }

    function test_DomainAndVersionAreCheckedThird() public {
        Submission memory x = _submission();
        x.e.consumerContract = address(0xBAD);
        _reject(x, CreditSnapshotV2Lib.WrongConsumer.selector);
        x = _submission();
        x.e.consumerChainId = 56;
        _reject(x, CreditSnapshotV2Lib.WrongConsumer.selector);

        x = _submission();
        x.d.networkContext = keccak256("another FHE key");
        _reject(x, CreditSnapshotV2Lib.WrongEncryptionDomain.selector);
        x = _submission();
        x.d.inputSubmitter = address(0xBAD);
        x.s.encryptionDomain = h.domainDigest(x.d); // attested, but not configured here
        _reject(x, CreditSnapshotV2Lib.WrongEncryptionDomain.selector);
        x = _submission();
        x.d.consumerContract = address(0xBAD); // configured wrongly on both sides
        x.s.encryptionDomain = h.domainDigest(x.d);
        x.e.encryptionDomain = x.s.encryptionDomain;
        _reject(x, CreditSnapshotV2Lib.WrongEncryptionDomain.selector);
        x = _submission();
        x.d.hostChainId = 56;
        x.s.encryptionDomain = h.domainDigest(x.d);
        x.e.encryptionDomain = x.s.encryptionDomain;
        _reject(x, CreditSnapshotV2Lib.WrongEncryptionDomain.selector);

        x = _submission();
        x.e.policyVersion += 1;
        _reject(x, CreditSnapshotV2Lib.WrongPolicyVersion.selector);
        x = _submission();
        x.e.lastSnapshotVersion = x.s.snapshotVersion;
        _reject(x, CreditSnapshotV2Lib.ReplayedAttestation.selector);
        x.e.lastSnapshotVersion = x.s.snapshotVersion + 1;
        _reject(x, CreditSnapshotV2Lib.StaleSnapshot.selector);
    }

    function test_InvalidEncryptionDomains() public {
        for (uint256 i = 0; i < 6; i++) {
            EncryptionDomainV2 memory d = _domain();
            if (i == 0) d.scheme = 0;
            else if (i == 1) d.hostChainId = 0;
            else if (i == 2) d.consumerContract = address(0);
            else if (i == 3) d.inputSubmitter = address(0);
            else if (i == 4) d.networkContext = 0;
            else d.inputLayout = 0;
            vm.expectRevert(CreditSnapshotV2Lib.InvalidEncryptionDomain.selector);
            h.domainDigest(d);
        }
    }

    /// @dev Recorded so that a change is noticed. Not frozen: Group B is provisional.
    function test_ProvisionalVerifierSelector() public pure {
        assertEq(
            ICreditEligibilityVerifierV2.verifyResult.selector,
            bytes4(
                keccak256(
                    "verifyResult((bytes32,bytes32,bytes32,uint256,address,uint64,bytes32,bytes32,uint64,uint256,address,bytes32,uint64,bool),bytes)"
                )
            )
        );
    }
}
