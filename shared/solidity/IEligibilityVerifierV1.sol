// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {OrderV1} from "./OrderV1.sol";

/// @notice Adapter between the order contracts and the generated Groth16 verifier.
/// @dev INTERFACE ONLY. No verifier exists in M00. Mahesh delivers the
///      implementation; a mock may exist only under contracts/test/.
interface IEligibilityVerifierV1 {
    error MalformedProof();
    error InvalidProof();
    error UnrecognizedCredentialRoot(uint256 credentialRoot);
    error CredentialRootRetired(uint256 credentialRoot, uint64 acceptedUntil);
    error UnauthorizedPolicy(uint256 policyRoot, uint64 policyVersion);
    error OrderExpired(uint64 expiry, uint256 timestamp);
    error WrongChain();

    /// @notice Reverts with a typed error unless the proof authorizes exactly this order.
    /// @dev Callers MUST compare the return value with this function's selector.
    ///      A bare "did not revert" check would accept an address whose fallback
    ///      function silently succeeds.
    ///      `credentialRoot` is public input 0. The prover supplies it, and the
    ///      implementation checks it against the root registry. It derives inputs
    ///      1 to 5 from the order itself, so a caller cannot supply inconsistent
    ///      ones, and checks the order's policy root and version in the registry.
    /// @param proof abi.encode(uint256[2] a, uint256[2][2] b, uint256[2] c): 256
    ///        bytes, with G2 coordinates in the order the EVM pairing precompile expects.
    /// @return magic `IEligibilityVerifierV1.verifyEligibility.selector`
    function verifyEligibility(OrderV1 calldata order, uint256 credentialRoot, bytes calldata proof)
        external
        view
        returns (bytes4 magic);

    /// @notice keccak256 of the verification key, pinned in the release manifest.
    function verificationKeyHash() external view returns (bytes32);
}
