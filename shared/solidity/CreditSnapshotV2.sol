// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Issuer attestation over a borrower's history AND the exact encrypted
///         inputs. PROVISIONAL until A01. Mirrors shared/src/credit/snapshot.ts.
/// @dev TRUST MODEL. The history head shows that the public records are complete
///      and genuine. It says nothing about ciphertexts. An FHE input proof shows
///      that somebody knew the plaintext, not that it is true. The authorized
///      issuer is trusted for the link, and its signature over the exact input
///      identifiers is the only evidence of it. A compromised issuer can attest
///      to false ciphertexts. This contract cannot detect that.

/// @dev PROVISIONAL, as its type name says. Identifiers are opaque bytes32 values.
struct EncryptionDomainV2 {
    bytes32 scheme;
    uint256 hostChainId;
    address consumerContract;
    address inputSubmitter; // the account the FHE input proof names as the user
    bytes32 networkContext;
    bytes32 inputLayout;
}

struct RepaymentSnapshotV2 {
    uint256 consumerChainId;
    address consumerContract;
    uint256 sourceChainId;
    address sourceContract;
    bytes32 borrowerCommitment;
    uint64 snapshotVersion; // strictly increasing per borrower and consumer
    uint64 policyVersion;
    uint64 recordCount;
    bytes32 historyHead; // 0 exactly when recordCount is 0
    bytes32 recordsDigest;
    uint64 finalizedBlockNumber;
    bytes32 finalizedBlockHash;
    address issuer;
    bytes32 encryptionDomain;
    uint64 encryptedInputCount;
    bytes32 encryptedInputsDigest;
    uint64 issuedAt;
    uint64 expiresAt;
}

library CreditSnapshotV2Lib {
    error InvalidConsumer();
    error InvalidSource();
    error InvalidBorrower();
    error InvalidSnapshotVersion();
    error InvalidPolicyVersion();
    error InvalidHistoryHead();
    error InvalidRecordsDigest();
    error InvalidSourceEvent();
    error InvalidIssuer();
    error InvalidEncryptionDomain();
    error InvalidEncryptedInputs();
    error InvalidIssuedAt();
    error InvalidExpiry();
    error InvalidOutcomeDigest();

    error InvalidSignature();
    error WrongIssuer();
    error UnauthorizedIssuer();
    error UnapprovedSource();
    error WrongBorrower();
    error AttestationNotYetValid();
    error AttestationExpired();
    error UnfinalizedSnapshot();
    error IncompleteHistory();
    error HistoryHeadMismatch();
    error WrongConsumer();
    error WrongEncryptionDomain();
    error WrongPolicyVersion();
    error ReplayedAttestation();
    error StaleSnapshot();
    error MalformedEncryptedInputs();
    error EncryptedInputMismatch();

    uint64 internal constant MAX_ATTESTATION_LIFETIME = 1 days;
    uint256 private constant HALF_ORDER =
        0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;

    bytes32 internal constant RECORD_TYPEHASH = keccak256(
        "ZWARepaymentRecordV2(bytes32 outcomeDigest,uint64 blockNumber,bytes32 blockHash,bytes32 transactionHash,uint32 logIndex,uint64 policyVersion)"
    );
    bytes32 internal constant DOMAIN_TYPEHASH = keccak256(
        "ZWAEncryptionDomainV2Provisional(bytes32 scheme,uint256 hostChainId,address consumerContract,address inputSubmitter,bytes32 networkContext,bytes32 inputLayout)"
    );
    bytes32 internal constant SNAPSHOT_TYPEHASH = keccak256(
        "ZWARepaymentSnapshotV2(uint256 consumerChainId,address consumerContract,uint256 sourceChainId,address sourceContract,bytes32 borrowerCommitment,uint64 snapshotVersion,uint64 policyVersion,uint64 recordCount,bytes32 historyHead,bytes32 recordsDigest,uint64 finalizedBlockNumber,bytes32 finalizedBlockHash,address issuer,bytes32 encryptionDomain,uint64 encryptedInputCount,bytes32 encryptedInputsDigest,uint64 issuedAt,uint64 expiresAt)"
    );

    function recordDigest(
        bytes32 outcomeDigest,
        uint64 blockNumber,
        bytes32 blockHash,
        bytes32 transactionHash,
        uint32 logIndex,
        uint64 policyVersion
    ) internal pure returns (bytes32) {
        if (outcomeDigest == 0) revert InvalidOutcomeDigest();
        if (blockNumber == 0 || blockHash == 0 || transactionHash == 0) {
            revert InvalidSourceEvent();
        }
        if (policyVersion == 0) revert InvalidPolicyVersion();
        return keccak256(
            abi.encode(
                RECORD_TYPEHASH,
                outcomeDigest,
                blockNumber,
                blockHash,
                transactionHash,
                logIndex,
                policyVersion
            )
        );
    }

    function domainDigest(EncryptionDomainV2 memory d) internal pure returns (bytes32) {
        if (
            d.scheme == 0 || d.hostChainId == 0 || d.consumerContract == address(0)
                || d.inputSubmitter == address(0) || d.networkContext == 0 || d.inputLayout == 0
        ) revert InvalidEncryptionDomain();
        return keccak256(abi.encode(DOMAIN_TYPEHASH, d));
    }

    /// @notice keccak256 of the identifiers in order. Rejects zero and repeated ones.
    /// @dev Quadratic in the length of the WHOLE history, because there is one
    ///      identifier per record. The limit of 255 handles per input proof does not
    ///      bound it: a longer history uses several proofs. Measured locally: 5.4M gas
    ///      for 255 identifiers, 82M for 1,000. Must be replaced or capped before use:
    ///      docs/M00-GROUP-B-CREDIT.md, section 10.
    function inputsDigest(bytes32[] memory identifiers) internal pure returns (bytes32) {
        for (uint256 i = 0; i < identifiers.length; i++) {
            if (identifiers[i] == 0) revert MalformedEncryptedInputs();
            for (uint256 j = 0; j < i; j++) {
                if (identifiers[i] == identifiers[j]) revert MalformedEncryptedInputs();
            }
        }
        return keccak256(abi.encodePacked(identifiers));
    }

    function validate(RepaymentSnapshotV2 memory s) internal pure {
        if (s.consumerChainId == 0 || s.consumerContract == address(0)) revert InvalidConsumer();
        if (s.sourceChainId == 0 || s.sourceContract == address(0)) revert InvalidSource();
        if (s.borrowerCommitment == 0) revert InvalidBorrower();
        if (s.snapshotVersion == 0) revert InvalidSnapshotVersion();
        if (s.policyVersion == 0) revert InvalidPolicyVersion();
        if (s.recordsDigest == 0) revert InvalidRecordsDigest();
        if (s.finalizedBlockNumber == 0 || s.finalizedBlockHash == 0) revert InvalidSourceEvent();
        if (s.issuer == address(0)) revert InvalidIssuer();
        if (s.encryptionDomain == 0) revert InvalidEncryptionDomain();
        if (s.encryptedInputsDigest == 0) revert InvalidEncryptedInputs();
        if (s.issuedAt == 0) revert InvalidIssuedAt();
        if (s.expiresAt == 0) revert InvalidExpiry();
        if ((s.recordCount == 0) != (s.historyHead == 0)) revert InvalidHistoryHead();
        if (s.expiresAt <= s.issuedAt || s.expiresAt - s.issuedAt > MAX_ATTESTATION_LIFETIME) {
            revert InvalidExpiry();
        }
    }

    /// @notice The exact 32 bytes an issuer signs, with no additional prefix.
    function snapshotDigest(RepaymentSnapshotV2 memory s) internal pure returns (bytes32) {
        validate(s);
        return keccak256(abi.encode(SNAPSHOT_TYPEHASH, s));
    }

    /// @dev Everything here is read by the consumer. Nothing comes from the issuer.
    struct Expected {
        uint256 timestamp;
        bool issuerAuthorized; // for the address in snapshot.issuer
        bool sourceApproved; // for the chain and contract in the snapshot
        bytes32 borrowerCommitment;
        uint64 sourceCount; // loanHistory() of the source contract
        bytes32 sourceHead;
        uint64 sourceFinalizedBlock;
        uint256 consumerChainId;
        address consumerContract;
        bytes32 encryptionDomain; // digest of the consumer's configured domain
        uint64 policyVersion;
        uint64 lastSnapshotVersion; // 0 if none was accepted yet
    }

    /// @notice Steps 1 to 4 of the acceptance sequence, in order. The caller must
    ///         then have the FHE runtime validate `identifiers`, record
    ///         snapshotVersion and the digest, and only then compute.
    /// @dev Records are not passed on chain: equality of count and head with the
    ///      source contract already proves completeness.
    function requireAuthenticated(
        RepaymentSnapshotV2 memory s,
        bytes memory signature,
        EncryptionDomainV2 memory domain,
        bytes32[] memory identifiers,
        Expected memory e
    ) internal pure returns (bytes32 attestationDigest) {
        attestationDigest = snapshotDigest(s);
        // 1. Issuer
        if (_recover(attestationDigest, signature) != s.issuer) revert WrongIssuer();
        if (!e.issuerAuthorized) revert UnauthorizedIssuer();
        // 2. Source history
        if (!e.sourceApproved) revert UnapprovedSource();
        if (s.borrowerCommitment != e.borrowerCommitment) revert WrongBorrower();
        if (e.timestamp < s.issuedAt) revert AttestationNotYetValid();
        if (e.timestamp > s.expiresAt) revert AttestationExpired();
        if (s.finalizedBlockNumber > e.sourceFinalizedBlock) revert UnfinalizedSnapshot();
        if (s.recordCount != e.sourceCount) revert IncompleteHistory();
        if (s.historyHead != e.sourceHead) revert HistoryHeadMismatch();
        // 3. Domain and version
        if (s.consumerChainId != e.consumerChainId || s.consumerContract != e.consumerContract) {
            revert WrongConsumer();
        }
        if (
            domainDigest(domain) != s.encryptionDomain || s.encryptionDomain != e.encryptionDomain
                || domain.hostChainId != s.consumerChainId
                || domain.consumerContract != s.consumerContract
        ) revert WrongEncryptionDomain();
        if (s.policyVersion != e.policyVersion) revert WrongPolicyVersion();
        if (s.snapshotVersion == e.lastSnapshotVersion) revert ReplayedAttestation();
        if (s.snapshotVersion < e.lastSnapshotVersion) revert StaleSnapshot();
        // 4. The exact ciphertexts the issuer signed for, one per record
        if (
            inputsDigest(identifiers) != s.encryptedInputsDigest
                || identifiers.length != s.encryptedInputCount
                || s.encryptedInputCount != s.recordCount
        ) revert EncryptedInputMismatch();
    }

    /// @dev 65 bytes, r || s || v, low s, v 27 or 28. Matches recoverSigner in TypeScript.
    function _recover(bytes32 digest, bytes memory signature)
        private
        pure
        returns (address signer)
    {
        if (signature.length != 65) revert InvalidSignature();
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly ("memory-safe") {
            r := mload(add(signature, 0x20))
            s := mload(add(signature, 0x40))
            v := byte(0, mload(add(signature, 0x60)))
        }
        if (uint256(s) > HALF_ORDER || (v != 27 && v != 28)) revert InvalidSignature();
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert InvalidSignature();
    }
}
