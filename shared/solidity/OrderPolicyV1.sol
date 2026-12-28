// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {OrderV1, OrderV1Lib} from "./OrderV1.sol";
import {ProtocolFeesV1} from "./ProtocolFeesV1.sol";

/// @notice Clock rules for issuing, executing and refunding an order, kept apart
///         from its encoding. Mirrors shared/src/order-policy.ts.
library OrderPolicyV1 {
    error ExpiryTooFar();
    error ExpiryTooSoon();
    error MaxFeeTooLow();
    error SellRefundNotRecipient();
    error AlreadyExecuted();
    error OrderExpired();
    error RefundNotOpen();

    /// @dev Longest time a customer can wait for the refund path to open.
    uint256 internal constant MAX_LIFETIME = 1 days;
    uint256 internal constant MIN_LIFETIME = 30 minutes;

    /// @notice The order-local part of what must hold before anyone is asked to pay.
    /// @dev Necessary, never sufficient. The complete rule is `authorizeFunding` in
    ///      shared/src/funding-gate.ts, which also needs chain state and a quote.
    ///      An address can be funded before the factory ever sees the order, so
    ///      this protects customers off chain. NEVER call it from a refund: an
    ///      order that breaks it must still be refundable after expiry.
    function requireIssuable(OrderV1 memory o, uint256 timestamp) internal pure {
        OrderV1Lib.validate(o);
        if (o.expiry > timestamp + MAX_LIFETIME) revert ExpiryTooFar();
        if (o.expiry < timestamp + MIN_LIFETIME) revert ExpiryTooSoon();
        if (o.direction == OrderV1Lib.BUY) {
            ProtocolFeesV1.buyFee(o.exactInput, o.maxFee);
        } else {
            if (o.maxFee < ProtocolFeesV1.fee(o.minOutput, ProtocolFeesV1.TRADE_FEE_BPS)) {
                revert MaxFeeTooLow();
            }
            // The proof covers `recipient`. Refunding a restricted token anywhere
            // else would send it to an address nobody approved.
            if (o.refundTo != o.recipient) revert SellRefundNotRecipient();
        }
    }

    /// @notice Order-local execution rules. The factory must also check the token
    ///         list, cap, pause flag, policy and eligibility proof.
    /// @param executed from the factory's permanent record
    function requireExecutable(
        OrderV1 memory o,
        uint256 chainId,
        address factory,
        uint256 timestamp,
        bool executed
    ) internal pure {
        OrderV1Lib.validate(o);
        OrderV1Lib.requireDomain(o, chainId, factory);
        if (executed) revert AlreadyExecuted();
        if (OrderV1Lib.isExpired(o, timestamp)) revert OrderExpired();
    }

    /// @notice The COMPLETE refund rule. Do not add conditions to it.
    /// @dev The parameter list is the guarantee: there is no way to pass a proof,
    ///      root, policy, token list, pause flag or adapter, so none can block it.
    ///      After execution only surplus or late funds can remain.
    /// @return to the immutable destination, never a caller's choice
    function requireRefundable(
        OrderV1 memory o,
        uint256 chainId,
        address factory,
        uint256 timestamp,
        bool executed
    ) internal pure returns (address to) {
        OrderV1Lib.validate(o);
        OrderV1Lib.requireDomain(o, chainId, factory);
        if (!executed && !OrderV1Lib.isExpired(o, timestamp)) revert RefundNotOpen();
        return o.refundTo;
    }
}
