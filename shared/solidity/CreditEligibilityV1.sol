// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Loan terms and offer-bound credit eligibility. Mirrors shared/src/credit/eligibility.ts.

struct LoanTermsV1 {
    uint256 chainId;
    address lender; // ZWA lending contract executing the loan
    bytes32 offerId;
    bytes32 marketId;
    address borrower; // makes a result unusable by anyone else
    address collateralToken;
    uint256 collateralAmount;
    address loanToken;
    uint256 principal;
    uint16 protocolFeeBps; // standard ZWA fee unless validly waived
    uint64 dueAt;
    uint64 offerExpiry;
}

struct EligibilityResultV1 {
    bytes32 borrowerCommitment;
    bytes32 offerId;
    bytes32 loanTermsHash;
    uint256 sourceChainId;
    address sourceContract;
    uint64 sourceRecordVersion; // snapshotVersion used by the computation
    bytes32 sourceHistoryHead; // must equal the head the lending contract stores now
    uint64 policyVersion;
    uint256 destinationChainId;
    address destinationVerifier;
    bytes32 nonce;
    uint64 expiry;
    bool eligible;
}

library CreditEligibilityV1Lib {
    bytes32 internal constant TERMS_TYPEHASH = keccak256(
        "ZWALoanTermsV1(uint256 chainId,address lender,bytes32 offerId,bytes32 marketId,address borrower,address collateralToken,uint256 collateralAmount,address loanToken,uint256 principal,uint16 protocolFeeBps,uint64 dueAt,uint64 offerExpiry)"
    );
    bytes32 internal constant RESULT_TYPEHASH = keccak256(
        "ZWAEligibilityResultV1(bytes32 borrowerCommitment,bytes32 offerId,bytes32 loanTermsHash,uint256 sourceChainId,address sourceContract,uint64 sourceRecordVersion,bytes32 sourceHistoryHead,uint64 policyVersion,uint256 destinationChainId,address destinationVerifier,bytes32 nonce,uint64 expiry,bool eligible)"
    );

    function termsHash(LoanTermsV1 memory t) internal pure returns (bytes32) {
        return keccak256(abi.encode(TERMS_TYPEHASH, t));
    }

    function resultDigest(EligibilityResultV1 memory r) internal pure returns (bytes32) {
        return keccak256(abi.encode(RESULT_TYPEHASH, r));
    }
}

/// @notice Authenticates an eligibility result.
/// @dev INTERFACE ONLY. Akshay delivers the implementation once A01 settles
///      whether it checks a native Zama decryption proof or an approved relay.
interface ICreditEligibilityVerifierV1 {
    error UnauthenticatedResult();
    error WrongDestination();
    error ResultExpired();

    /// @notice Reverts unless `attestation` authenticates `resultDigest(result)`
    ///         for this chain and this contract.
    /// @dev Authenticity only. The lending contract must still check
    ///      `result.eligible`, the borrower, offer, terms hash, source, record
    ///      version, current history head, policy version, expiry and nonce, and
    ///      consume the nonce.
    ///      It must wrap this call in try/catch with a gas cap and fall back to
    ///      the standard fee, so a failure never waives a fee or blocks a loan.
    /// @return magic `ICreditEligibilityVerifierV1.verifyResult.selector`
    function verifyResult(EligibilityResultV1 calldata result, bytes calldata attestation)
        external
        view
        returns (bytes4 magic);
}
