// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Canonical ZWA order, version 1. Mirrors shared/src/order.ts.
/// @dev FROZEN after M00 approval. Any change needs a new type name (V2), new
///      vectors, and agreement from Mahesh, Vikram and Akshay.
struct OrderV1 {
    uint256 chainId; // destination chain
    address factory; // order factory on that chain
    uint8 direction; // 0 = BUY, 1 = SELL
    address tokenIn;
    address tokenOut;
    uint256 exactInput; // atomic units of tokenIn, inclusive of a BUY fee
    uint256 minOutput; // atomic units of tokenOut, net to the recipient
    uint256 maxFee; // settlement currency: tokenIn on BUY, tokenOut on SELL
    address recipient;
    address refundTo; // BNB Chain refund of tokenIn, not the ZEC refund address
    uint64 expiry; // executable while block.timestamp <= expiry
    bytes32 nonce;
    uint256 policyRoot; // canonical nonzero BN254 scalar
    uint64 policyVersion;
}

library OrderV1Lib {
    error InvalidChainId();
    error InvalidFactory();
    error InvalidDirection();
    error InvalidToken();
    error IdenticalTokens();
    error InvalidExactInput();
    error InvalidMinOutput();
    error InvalidMaxFee();
    error InvalidRecipient();
    error InvalidRefundAddress();
    error InvalidExpiry();
    error InvalidNonce();
    error InvalidPolicyRoot();
    error InvalidPolicyVersion();
    error WrongChain();
    error WrongFactory();

    uint256 internal constant BN254_SCALAR_FIELD =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;

    /// @dev Amounts are encoded as uint256 but bounded to 128 bits so fee math cannot overflow.
    uint256 internal constant MAX_AMOUNT = type(uint128).max;

    uint8 internal constant BUY = 0;
    uint8 internal constant SELL = 1;

    bytes32 internal constant TYPEHASH = keccak256(
        "ZWAOrderV1(uint256 chainId,address factory,uint8 direction,address tokenIn,address tokenOut,uint256 exactInput,uint256 minOutput,uint256 maxFee,address recipient,address refundTo,uint64 expiry,bytes32 nonce,uint256 policyRoot,uint64 policyVersion)"
    );

    /// @notice Validate the order, then return its commitment, which is also its CREATE2 salt.
    function commitment(OrderV1 memory o) internal pure returns (bytes32) {
        validate(o);
        return keccak256(abi.encode(TYPEHASH, o));
    }

    /// @notice Structural validity. Says nothing about chain, factory, clock or policy approval.
    function validate(OrderV1 memory o) internal pure {
        if (o.chainId == 0) revert InvalidChainId();
        if (o.factory == address(0)) revert InvalidFactory();
        if (o.direction > SELL) revert InvalidDirection();
        if (o.tokenIn == address(0) || o.tokenOut == address(0)) revert InvalidToken();
        if (o.tokenIn == o.tokenOut) revert IdenticalTokens();
        if (o.exactInput == 0 || o.exactInput > MAX_AMOUNT) revert InvalidExactInput();
        if (o.minOutput == 0 || o.minOutput > MAX_AMOUNT) revert InvalidMinOutput();
        if (o.maxFee >= (o.direction == BUY ? o.exactInput : o.minOutput)) revert InvalidMaxFee();
        if (o.recipient == address(0) || _isSink(o, o.recipient)) revert InvalidRecipient();
        if (o.refundTo == address(0) || _isSink(o, o.refundTo)) revert InvalidRefundAddress();
        if (o.expiry == 0) revert InvalidExpiry();
        if (o.nonce == bytes32(0)) revert InvalidNonce();
        if (o.policyRoot == 0 || o.policyRoot >= BN254_SCALAR_FIELD) revert InvalidPolicyRoot();
        if (o.policyVersion == 0) revert InvalidPolicyVersion();
    }

    /// @notice The factory calls this with block.chainid and address(this).
    function requireDomain(OrderV1 memory o, uint256 chainId, address factory) internal pure {
        if (o.chainId != chainId) revert WrongChain();
        if (o.factory != factory) revert WrongFactory();
    }

    /// @notice The expiry second itself is executable; refunds open one second later.
    function isExpired(OrderV1 memory o, uint256 timestamp) internal pure returns (bool) {
        return timestamp > o.expiry;
    }

    /// @dev Tokens sent to the factory or to a token contract would be stranded.
    function _isSink(OrderV1 memory o, address a) private pure returns (bool) {
        return a == o.factory || a == o.tokenIn || a == o.tokenOut;
    }
}
