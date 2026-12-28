// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {EligibilityResultV2, ICreditEligibilityVerifierV2} from "./CreditEligibilityV2.sol";

/// @notice Bounded call to a credit verifier. No verifier behaviour can make
///         `check` revert, so a broken verifier costs a discount and never a loan.
/// @dev Solidity's try/catch does not give this. It still reverts the caller when
///      the target has no code or when the return data does not decode.
library CreditVerifierCallV2 {
    error InvalidVerifierConfig();

    struct Config {
        address verifier;
        bytes32 codeHash; // pinned when configured, compared on every call
        uint256 gasCap;
    }

    /// @dev AUTHENTIC is the only value that may lead to a waiver.
    enum Status {
        NOT_CONFIGURED,
        BAD_ATTESTATION_SIZE,
        INSUFFICIENT_GAS,
        CALL_FAILED,
        MALFORMED_RETURN,
        AUTHENTIC
    }

    uint256 internal constant MIN_GAS_CAP = 30_000;
    uint256 internal constant MAX_GAS_CAP = 5_000_000;
    uint256 internal constant MAX_ATTESTATION_BYTES = 16_384;
    /// @dev Covers the cold account access and the instructions around the call.
    uint256 private constant OVERHEAD = 10_000;
    uint256 private constant MAX_RESERVE = type(uint64).max;

    /// @notice Validate and pin a verifier. Call it from the administrator's setter.
    function configure(address verifier, uint256 gasCap) internal view returns (Config memory c) {
        if (verifier.code.length == 0 || verifier == address(this)) revert InvalidVerifierConfig();
        if (gasCap < MIN_GAS_CAP || gasCap > MAX_GAS_CAP) revert InvalidVerifierConfig();
        return Config(verifier, verifier.codehash, gasCap);
    }

    /// @notice Never reverts because of the verifier, its return data or its gas use.
    /// @param gasReserve gas that must remain for opening the loan. If the
    ///        transaction cannot cover the cap and the reserve, the verifier is not
    ///        called at all and the caller continues without a waiver.
    function check(
        Config memory c,
        EligibilityResultV2 memory result,
        bytes memory attestation,
        uint256 gasReserve
    ) internal view returns (Status) {
        address verifier = c.verifier;
        uint256 gasCap = c.gasCap;
        if (
            gasCap < MIN_GAS_CAP || gasCap > MAX_GAS_CAP || verifier.code.length == 0
                || verifier.codehash != c.codeHash
        ) return Status.NOT_CONFIGURED;
        if (attestation.length == 0 || attestation.length > MAX_ATTESTATION_BYTES) {
            return Status.BAD_ATTESTATION_SIZE;
        }

        bytes memory data =
            abi.encodeCall(ICreditEligibilityVerifierV2.verifyResult, (result, attestation));

        // EIP-150 forwards at most 63/64 of the remaining gas. Without this check a
        // caller could starve the verifier, or leave too little to open the loan.
        if (gasReserve > MAX_RESERVE || gasleft() < gasReserve + gasCap + gasCap / 63 + OVERHEAD) {
            return Status.INSUFFICIENT_GAS;
        }

        bool ok;
        uint256 size;
        bytes32 word;
        assembly ("memory-safe") {
            // Copies at most 32 bytes into scratch space, however much is returned.
            ok := staticcall(gasCap, verifier, add(data, 0x20), mload(data), 0x00, 0x20)
            size := returndatasize()
            word := mload(0x00)
        }
        if (!ok) return Status.CALL_FAILED;
        if (size != 32 || word != bytes32(ICreditEligibilityVerifierV2.verifyResult.selector)) {
            return Status.MALFORMED_RETURN;
        }
        return Status.AUTHENTIC;
    }
}
