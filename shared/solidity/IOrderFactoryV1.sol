// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {OrderV1} from "./OrderV1.sol";

/// @notice What the order factory must guarantee. Implemented by Vikram (V03 to V05).
/// @dev INTERFACE ONLY. The factory:
///      1. MUST NOT be upgradeable, a proxy, pausable for refunds or able to
///         self-destruct. Funds can sit at an undeployed address that only this
///         exact code at this exact address can reach.
///      2. MUST record an execution in its own storage before any external call,
///         and MUST NOT clear it. The code at the order address is not evidence:
///         a contract that self-destructs in its creation transaction can be
///         deployed again at the same address.
///      3. MUST make `refund` work for an address that was funded but never
///         deployed, using only OrderPolicyV1.requireRefundable.
///      4. MUST leave the input in place when execution fails.
interface IOrderFactoryV1 {
    event OrderExecuted(
        bytes32 indexed commitment,
        address indexed orderAddress,
        address indexed recipient,
        uint256 amountIn,
        uint256 amountOut,
        uint256 protocolFee
    );
    event OrderRefunded(
        bytes32 indexed commitment,
        address indexed orderAddress,
        address indexed refundTo,
        uint256 amount
    );

    /// @notice keccak256 of the exact creation code. The service compares it with
    ///         its own value before it shows any address.
    function initCodeHash() external view returns (bytes32);

    function orderAddress(OrderV1 calldata order) external view returns (address);

    /// @notice 0 if never executed. Set once and never cleared.
    function executedAt(bytes32 commitment) external view returns (uint64);

    /// @notice Anyone may call. The proof, not the caller, authorizes spending.
    function execute(OrderV1 calldata order, uint256 credentialRoot, bytes calldata proof)
        external
        returns (uint256 amountOut);

    /// @notice Anyone may call. Sends the whole tokenIn balance to order.refundTo.
    ///         May be called again when more funds arrive.
    /// @dev If the token itself refuses the transfer, for example because the asset
    ///      issuer blocked refundTo, this reverts and the balance stays. There is
    ///      deliberately no other destination and no operator override.
    function refund(OrderV1 calldata order) external returns (uint256 amount);
}
