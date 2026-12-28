// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {
    EligibilityResultV2,
    ICreditEligibilityVerifierV2
} from "@zwa/shared/CreditEligibilityV2.sol";
import {CreditVerifierCallV2} from "@zwa/shared/CreditVerifierCallV2.sol";

/// @dev Returns or reverts with exactly the bytes it was given.
contract RawVerifier {
    bytes internal response;
    bool internal reverts;

    constructor(bytes memory response_, bool reverts_) {
        (response, reverts) = (response_, reverts_);
    }

    fallback() external {
        bytes memory r = response;
        bool fails = reverts;
        assembly ("memory-safe") {
            if fails { revert(add(r, 0x20), mload(r)) }
            return(add(r, 0x20), mload(r))
        }
    }
}

/// @dev Returns `size` zero bytes, or reverts with them: a return-data bomb.
contract BombVerifier {
    uint256 internal immutable SIZE;
    bool internal immutable REVERTS;

    constructor(uint256 size, bool reverts) {
        (SIZE, REVERTS) = (size, reverts);
    }

    fallback() external {
        uint256 size = SIZE;
        bool fails = REVERTS;
        assembly ("memory-safe") {
            mstore(0, 0)
            if fails { revert(0, size) }
            return(0, size)
        }
    }
}

contract LoopVerifier {
    fallback() external {
        while (true) {}
    }
}

contract StateChangingVerifier {
    uint256 internal calls;

    function verifyResult(EligibilityResultV2 calldata, bytes calldata) external returns (bytes4) {
        calls++;
        return this.verifyResult.selector;
    }
}

/// @dev Accepts one attestation and otherwise reverts, as a real verifier would.
contract HonestVerifier is ICreditEligibilityVerifierV2 {
    error NotAuthentic();

    function verifyResult(EligibilityResultV2 calldata, bytes calldata attestation)
        external
        pure
        returns (bytes4)
    {
        if (keccak256(attestation) != keccak256("test attestation")) revert NotAuthentic();
        return ICreditEligibilityVerifierV2.verifyResult.selector;
    }
}

/// @dev Stands in for the lending contract: the waiver is optional, the loan is not.
contract LoanHarness {
    CreditVerifierCallV2.Config public config;
    uint256 public loans;
    CreditVerifierCallV2.Status public last;
    uint256 public gasForLoan;
    uint256 internal constant RESERVE = 200_000;

    function configure(address verifier, uint256 gasCap) external {
        config = CreditVerifierCallV2.configure(verifier, gasCap);
    }

    function force(address verifier, bytes32 codeHash, uint256 gasCap) external {
        config = CreditVerifierCallV2.Config(verifier, codeHash, gasCap);
    }

    function open(EligibilityResultV2 calldata result, bytes calldata attestation)
        external
        returns (bool waived)
    {
        CreditVerifierCallV2.Status status =
            CreditVerifierCallV2.check(config, result, attestation, RESERVE);
        gasForLoan = gasleft();
        last = status;
        loans++;
        return status == CreditVerifierCallV2.Status.AUTHENTIC;
    }
}

/// @notice Finding M1. Whatever the verifier does, the loan opens and the fee is not waived.
contract CreditVerifierCallV2Test is Test {
    LoanHarness internal lender;
    EligibilityResultV2 internal result;
    bytes32 internal magic = bytes32(bytes4(ICreditEligibilityVerifierV2.verifyResult.selector));
    uint256 internal constant CAP = 500_000;
    bytes internal constant ATTESTATION = "test attestation";

    function setUp() public {
        lender = new LoanHarness();
    }

    function _open(address verifier) internal returns (bool) {
        lender.configure(verifier, CAP);
        return lender.open(result, ATTESTATION);
    }

    function _noWaiver(address verifier, CreditVerifierCallV2.Status expected) internal {
        uint256 before = lender.loans();
        assertFalse(_open(verifier), "waived");
        assertEq(lender.loans(), before + 1, "loan did not open");
        assertEq(uint8(lender.last()), uint8(expected), "status");
        assertGt(lender.gasForLoan(), 200_000, "gas for the loan");
    }

    function _raw(bytes memory response) internal returns (address) {
        return address(new RawVerifier(response, false));
    }

    function test_HonestVerifier() public {
        address verifier = address(new HonestVerifier());
        assertTrue(_open(verifier));
        assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.AUTHENTIC));
        assertFalse(lender.open(result, "another attestation"));
        assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.CALL_FAILED));
        assertEq(lender.loans(), 2);
    }

    // The eight cases from the audit.

    function test_1_NoCode() public {
        lender.force(makeAddr("empty"), bytes32(0), CAP);
        assertFalse(lender.open(result, ATTESTATION));
        assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.NOT_CONFIGURED));
        assertEq(lender.loans(), 1);
    }

    function test_2_SilentFallback() public {
        _noWaiver(_raw(""), CreditVerifierCallV2.Status.MALFORMED_RETURN);
    }

    function test_3_ShortReturn() public {
        _noWaiver(_raw(hex"00"), CreditVerifierCallV2.Status.MALFORMED_RETURN);
        _noWaiver(
            _raw(abi.encodePacked(bytes4(magic))), CreditVerifierCallV2.Status.MALFORMED_RETURN
        );
    }

    function test_4_DirtyBytes4() public {
        _noWaiver(
            _raw(abi.encode(uint256(magic) | 1)), CreditVerifierCallV2.Status.MALFORMED_RETURN
        );
    }

    function test_5_WrongMagic() public {
        _noWaiver(
            _raw(abi.encode(bytes4(0x12345678))), CreditVerifierCallV2.Status.MALFORMED_RETURN
        );
        _noWaiver(_raw(abi.encode(true)), CreditVerifierCallV2.Status.MALFORMED_RETURN);
        _noWaiver(_raw(abi.encode(uint256(0))), CreditVerifierCallV2.Status.MALFORMED_RETURN);
    }

    function test_6_Revert() public {
        _noWaiver(address(new RawVerifier("", true)), CreditVerifierCallV2.Status.CALL_FAILED);
        // The right value in a revert is still a failure.
        _noWaiver(
            address(new RawVerifier(abi.encode(magic), true)),
            CreditVerifierCallV2.Status.CALL_FAILED
        );
    }

    function test_7_ConsumesAllItsGas() public {
        _noWaiver(address(new LoopVerifier()), CreditVerifierCallV2.Status.CALL_FAILED);
    }

    function test_8_StateChange() public {
        _noWaiver(address(new StateChangingVerifier()), CreditVerifierCallV2.Status.CALL_FAILED);
    }

    // Further malformed responses.

    function test_ReturnLengthMustBeExact() public {
        bytes memory word = abi.encode(magic);
        bytes memory short = new bytes(31);
        for (uint256 i = 0; i < 31; i++) {
            short[i] = word[i];
        }
        _noWaiver(_raw(short), CreditVerifierCallV2.Status.MALFORMED_RETURN);
        _noWaiver(_raw(bytes.concat(word, hex"00")), CreditVerifierCallV2.Status.MALFORMED_RETURN);
        _noWaiver(_raw(bytes.concat(word, word)), CreditVerifierCallV2.Status.MALFORMED_RETURN);
        assertTrue(_open(_raw(word)));
    }

    /// @dev try/catch would copy all of this into the caller's memory and pay for
    ///      it a second time, which this gas limit does not allow.
    function test_ReturnDataBombsCostOnlyTheCap() public {
        uint256 cap = 3_000_000;
        for (uint256 i = 0; i < 2; i++) {
            lender.configure(address(new BombVerifier(1_000_000, i == 1)), cap);
            (bool ok, bytes memory out) = address(lender).call{gas: cap + 500_000}(
                abi.encodeCall(lender.open, (result, ATTESTATION))
            );
            assertTrue(ok, "loan failed");
            assertFalse(abi.decode(out, (bool)));
            assertEq(
                uint8(lender.last()),
                uint8(
                    i == 1
                        ? CreditVerifierCallV2.Status.CALL_FAILED
                        : CreditVerifierCallV2.Status.MALFORMED_RETURN
                )
            );
        }
        assertEq(lender.loans(), 2);
    }

    function test_PrecompileCannotBeConfigured() public {
        vm.expectRevert(CreditVerifierCallV2.InvalidVerifierConfig.selector);
        lender.configure(address(4), CAP); // identity returns its input
        lender.force(address(4), address(4).codehash, CAP);
        assertFalse(lender.open(result, ATTESTATION));
    }

    function test_ConfigurationIsValidated() public {
        address verifier = address(new HonestVerifier());
        address[3] memory bad = [address(0), makeAddr("eoa"), address(lender)];
        for (uint256 i = 0; i < bad.length; i++) {
            vm.expectRevert(CreditVerifierCallV2.InvalidVerifierConfig.selector);
            lender.configure(bad[i], CAP);
        }
        uint256[4] memory caps = [uint256(0), 29_999, 5_000_001, type(uint256).max];
        for (uint256 i = 0; i < caps.length; i++) {
            vm.expectRevert(CreditVerifierCallV2.InvalidVerifierConfig.selector);
            lender.configure(verifier, caps[i]);
            // Even a corrupted stored value only costs the waiver.
            lender.force(verifier, verifier.codehash, caps[i]);
            assertFalse(lender.open(result, ATTESTATION));
            assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.NOT_CONFIGURED));
        }
        lender.configure(verifier, 30_000);
        lender.configure(verifier, 5_000_000);
    }

    function test_ReplacedCodeLosesTheWaiver() public {
        address verifier = address(new HonestVerifier());
        assertTrue(_open(verifier));
        vm.etch(verifier, address(new RawVerifier(abi.encode(magic), false)).code);
        assertFalse(lender.open(result, ATTESTATION));
        assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.NOT_CONFIGURED));
        vm.etch(verifier, "");
        assertFalse(lender.open(result, ATTESTATION));
        assertEq(lender.loans(), 3);
    }

    function test_AttestationSizeIsBounded() public {
        address verifier = _raw(abi.encode(magic));
        lender.configure(verifier, CAP);
        assertFalse(lender.open(result, ""));
        assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.BAD_ATTESTATION_SIZE));
        assertTrue(lender.open(result, new bytes(16_384)));
        assertFalse(lender.open(result, new bytes(16_385)));
        assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.BAD_ATTESTATION_SIZE));
        assertEq(lender.loans(), 3);
    }

    /// @dev At every gas limit the loan either opens with enough gas left, or the
    ///      whole transaction fails. A starved verifier can never yield a wrong answer.
    function test_GasExhaustion() public {
        lender.configure(address(new LoopVerifier()), CAP);
        lender.open(result, ATTESTATION); // warm storage
        uint256 skipped;
        uint256 called;
        for (uint256 limit = 150_000; limit <= 1_500_000; limit += 25_000) {
            (bool ok, bytes memory out) =
                address(lender).call{gas: limit}(abi.encodeCall(lender.open, (result, ATTESTATION)));
            assertTrue(ok, "loan failed");
            assertFalse(abi.decode(out, (bool)));
            if (lender.last() == CreditVerifierCallV2.Status.INSUFFICIENT_GAS) {
                skipped++;
            } else {
                assertEq(uint8(lender.last()), uint8(CreditVerifierCallV2.Status.CALL_FAILED));
                assertGe(lender.gasForLoan(), 200_000);
                called++;
            }
        }
        assertGt(skipped, 5);
        assertGt(called, 5);
    }

    /// @dev An honest verifier that is called always gets its full cap.
    function testFuzz_HonestVerifierIsNeverStarved(uint256 limit) public {
        lender.configure(address(new HonestVerifier()), CAP);
        limit = bound(limit, 250_000, 2_000_000);
        (bool ok,) =
            address(lender).call{gas: limit}(abi.encodeCall(lender.open, (result, ATTESTATION)));
        assertTrue(ok);
        assertTrue(
            lender.last() == CreditVerifierCallV2.Status.AUTHENTIC
                || lender.last() == CreditVerifierCallV2.Status.INSUFFICIENT_GAS
        );
    }

    function testFuzz_OnlyTheExactWordIsAccepted(bytes calldata response, bool reverts) public {
        vm.assume(keccak256(response) != keccak256(abi.encode(magic)));
        assertFalse(_open(address(new RawVerifier(response, reverts))));
        assertEq(lender.loans(), 1);
    }
}
