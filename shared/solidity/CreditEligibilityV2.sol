// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Offer-bound credit eligibility, version 2. PROVISIONAL until A01.
///         Mirrors shared/src/credit/eligibility.ts.
struct EligibilityResultV2 {
    bytes32 borrowerCommitment;
    bytes32 offerId;
    bytes32 loanTermsHash;
    uint256 sourceChainId;
    address sourceContract;
    uint64 snapshotVersion; // attestation whose ciphertexts were computed on
    bytes32 attestationDigest;
    bytes32 sourceHistoryHead; // must equal the head the lending contract stores now
    uint64 policyVersion;
    uint256 destinationChainId;
    address destinationVerifier;
    bytes32 nonce;
    uint64 expiry;
    bool eligible;
}

library CreditEligibilityV2Lib {
    error InvalidBorrower();
    error InvalidOfferId();
    error InvalidLoanTermsHash();
    error InvalidSource();
    error InvalidSnapshotVersion();
    error InvalidAttestation();
    error InvalidHistoryHead();
    error InvalidPolicyVersion();
    error InvalidChainId();
    error InvalidVerifier();
    error InvalidNonce();
    error InvalidExpiry();

    bytes32 internal constant RESULT_TYPEHASH = keccak256(
        "ZWAEligibilityResultV2(bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 snapshotVersion,bytes32 attestationDigest,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible)"
    );

    function validate(EligibilityResultV2 memory r) internal pure {
        if (r.borrowerCommitment == 0) revert InvalidBorrower();
        if (r.offerId == 0) revert InvalidOfferId();
        if (r.loanTermsHash == 0) revert InvalidLoanTermsHash();
        if (r.sourceChainId == 0 || r.sourceContract == address(0)) revert InvalidSource();
        if (r.snapshotVersion == 0) revert InvalidSnapshotVersion();
        if (r.attestationDigest == 0) revert InvalidAttestation();
        if (r.sourceHistoryHead == 0) revert InvalidHistoryHead();
        if (r.policyVersion == 0) revert InvalidPolicyVersion();
        if (r.destinationChainId == 0) revert InvalidChainId();
        if (r.destinationVerifier == address(0)) revert InvalidVerifier();
        if (r.nonce == 0) revert InvalidNonce();
        if (r.expiry == 0) revert InvalidExpiry();
    }

    function resultDigest(EligibilityResultV2 memory r) internal pure returns (bytes32) {
        validate(r);
        return keccak256(abi.encode(RESULT_TYPEHASH, r));
    }
}

/// @notice Authenticates an eligibility result.
/// @dev INTERFACE ONLY. Akshay delivers the implementation once A01 settles
///      whether it checks a native Zama decryption proof or an approved relay.
interface ICreditEligibilityVerifierV2 {
    /// @notice Reverts unless `attestation` authenticates `resultDigest(result)`
    ///         for this chain and this contract.
    /// @dev Authenticity only. The lending contract must call it through
    ///      CreditVerifierCallV2, never directly and never with try/catch: a
    ///      missing contract or malformed return value would revert the loan.
    ///      It must then compare every field with the values from
    ///      IBorrowerRegistryV2, ICreditSnapshotSourceV2 and its own storage,
    ///      check expiry and `eligible`, and consume the nonce.
    /// @return magic `ICreditEligibilityVerifierV2.verifyResult.selector`
    function verifyResult(EligibilityResultV2 calldata result, bytes calldata attestation)
        external
        view
        returns (bytes4 magic);
}
