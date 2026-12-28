// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;
import {Test, console2} from "forge-std/Test.sol";
import {OrderV1, OrderV1Lib} from "@zwa/shared/OrderV1.sol";
import {EligibilityInputsV1} from "@zwa/shared/EligibilityInputsV1.sol";
import {LoanOutcomeV1, RepaymentRecordV1Lib} from "@zwa/shared/RepaymentRecordV1.sol";
import {EligibilityResultV1, LoanTermsV1, CreditEligibilityV1Lib, ICreditEligibilityVerifierV1} from "@zwa/shared/CreditEligibilityV1.sol";

contract SilentFallback { fallback() external {} }
contract DirtyMagic { fallback() external { assembly { mstore(0, not(0)) return(0, 32) } } }
contract ShortReturn { fallback() external { assembly { return(0, 4) } } }
contract Reverter { fallback() external { revert("down"); } }
contract GasBurner { fallback() external { while (true) {} } }
contract WrongMagic { fallback() external { assembly { mstore(0, 0) return(0, 32) } } }
contract GoodVerifier {
    function verifyResult(EligibilityResultV1 calldata, bytes calldata) external pure returns (bytes4) {
        return ICreditEligibilityVerifierV1.verifyResult.selector;
    }
}

/// Follows shared/solidity/CreditEligibilityV1.sol:68 literally: try/catch, gas cap, standard-fee fallback.
contract LenderPerSpec {
    ICreditEligibilityVerifierV1 v; bool public loanOpened; uint256 public feeBps;
    constructor(address a) { v = ICreditEligibilityVerifierV1(a); }
    function borrow(EligibilityResultV1 calldata r) external {
        feeBps = 50;
        try v.verifyResult{gas: 200_000}(r, hex"01") returns (bytes4 m) {
            if (m == ICreditEligibilityVerifierV1.verifyResult.selector) feeBps = 0;
        } catch {}
        loanOpened = true;
    }
}
/// Same policy using a bounded low-level staticcall.
contract LenderFixed {
    address v; bool public loanOpened; uint256 public feeBps;
    constructor(address a) { v = a; }
    function borrow(EligibilityResultV1 calldata r) external {
        feeBps = 50;
        bytes memory cd = abi.encodeCall(ICreditEligibilityVerifierV1.verifyResult, (r, hex"01"));
        bool ok; uint256 size; bytes32 w; address t = v;
        assembly { ok := staticcall(200000, t, add(cd, 32), mload(cd), 0, 32) size := returndatasize() w := mload(0) }
        if (ok && size == 32 && w == bytes32(ICreditEligibilityVerifierV1.verifyResult.selector)) feeBps = 0;
        loanOpened = true;
    }
}
contract H {
    function commitment(OrderV1 calldata o) external pure returns (bytes32) { return OrderV1Lib.commitment(o); }
    function outcome(LoanOutcomeV1 calldata o) external pure returns (bytes32) { return RepaymentRecordV1Lib.outcomeDigest(o); }
}

contract AdvTest is Test {
    H h = new H();
    EligibilityResultV1 r;
    function _try(address v) internal returns (bool perSpec, bool fixed_, uint256 feeFixed) {
        LenderPerSpec a = new LenderPerSpec(v); LenderFixed b = new LenderFixed(v);
        (perSpec,) = address(a).call{gas: 2_000_000}(abi.encodeCall(a.borrow, (r)));
        (fixed_,) = address(b).call{gas: 2_000_000}(abi.encodeCall(b.borrow, (r)));
        feeFixed = b.feeBps();
    }
    function test_TryCatchClaim() public {
        address[8] memory v = [address(new GoodVerifier()), address(new Reverter()), address(new GasBurner()), address(new WrongMagic()),
            address(0xDEAD), address(new SilentFallback()), address(new ShortReturn()), address(new DirtyMagic())];
        string[8] memory n = ["good", "reverts", "burns gas", "wrong magic", "NO CODE", "SILENT FALLBACK", "SHORT RETURN", "DIRTY bytes4"];
        for (uint256 i; i < 8; i++) {
            (bool p, bool f, uint256 fee) = _try(v[i]);
            console2.log(string.concat(n[i], " | loan opens per spec try/catch:"), p, "| low-level staticcall:", f);
            assertTrue(f); assertEq(fee, i == 0 ? 0 : 50);
            assertEq(p, i < 4, n[i]);
        }
    }
    function _order() internal pure returns (OrderV1 memory o) {
        o = OrderV1(56, address(0xFA), 0, address(0xA1), address(0xB2), 100e18, 5e17, 2e17, address(0xC3), address(0xD4), 1800000000, bytes32(uint256(1)), 7, 1);
    }
    function test_UnboundedExpiryIsNeverRefundable() public view {
        OrderV1 memory o = _order(); o.expiry = type(uint64).max;
        h.commitment(o); // accepted
        assertFalse(OrderV1Lib.isExpired(o, 253402300799)); // year 9999
        o.expiry = 1; h.commitment(o); // already-expired order also accepted by validate (clock is the factory's job)
    }
    function test_SolidityAcceptsOutcomesTypeScriptRejects() public view {
        LoanOutcomeV1 memory o = LoanOutcomeV1(97, address(0x1E), bytes32(0), bytes32(0), address(0), uint256(1) << 200, 3, 0, 0, 0);
        console2.logBytes32(h.outcome(o)); // zero loanId, borrower, token, closedAt, sequence; principal 2^200
    }
    function test_RepaidWithoutDueDateHasNoOutcome() public {
        LoanOutcomeV1 memory o = LoanOutcomeV1(97, address(0x1E), bytes32(uint256(1)), bytes32(uint256(2)), address(3), 250e18, 1, 0, 1790000000, 1);
        vm.expectRevert(RepaymentRecordV1Lib.InconsistentOutcome.selector); h.outcome(o);
        o.outcome = 2; vm.expectRevert(RepaymentRecordV1Lib.InconsistentOutcome.selector); h.outcome(o);
        o.outcome = 3; h.outcome(o); o.outcome = 4; h.outcome(o); // only negative outcomes can be recorded
    }
    function testFuzz_EveryFieldBound(uint256 seed) public view {
        OrderV1 memory o = _order(); bytes32 c = h.commitment(o); uint256 f = seed % 12; uint256 d = 1 + (seed >> 8) % 1e9;
        if (f == 0) o.chainId += d; else if (f == 1) o.factory = address(uint160(o.factory) + uint160(d) * 7919);
        else if (f == 2) o.tokenIn = address(uint160(o.tokenIn) + uint160(d) * 7919); else if (f == 3) o.tokenOut = address(uint160(o.tokenOut) + uint160(d) * 7919);
        else if (f == 4) o.exactInput += d; else if (f == 5) o.minOutput += d; else if (f == 6) o.maxFee += d;
        else if (f == 7) o.recipient = address(uint160(o.recipient) + uint160(d) * 7919); else if (f == 8) o.refundTo = address(uint160(o.refundTo) + uint160(d) * 7919);
        else if (f == 9) o.expiry += uint64(d); else if (f == 10) o.nonce = bytes32(uint256(o.nonce) + d); else o.policyRoot += d;
        assertNotEq(h.commitment(o), c);
        uint256[6] memory a = EligibilityInputsV1.pack(_order(), 9); uint256[6] memory b = EligibilityInputsV1.pack(o, 9);
        assertTrue(a[2] != b[2] || a[3] != b[3]);
    }
}

contract Suicidal { constructor() payable {} function die(address payable to) external { selfdestruct(to); } }
contract OneTxFactory {
    uint256 public runs;
    function run(bytes32 salt) external returns (address a) { Suicidal s = new Suicidal{salt: salt}(); a = address(s); s.die(payable(msg.sender)); runs++; }
}
/// Run with --isolate so every external call is its own transaction (EIP-6780 semantics).
contract RedeployTest is Test {
    function test_SameSaltRedeploysAfterSameTxSelfdestruct() public {
        OneTxFactory f = new OneTxFactory();
        address a = f.run(bytes32(uint256(1))); address b = f.run(bytes32(uint256(1)));
        assertEq(a, b); assertEq(f.runs(), 2);
    }
    receive() external payable {}
}
