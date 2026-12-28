// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Protocol fee arithmetic. Mirrors shared/src/fees.ts. Rounds down.
library ProtocolFeesV1 {
    error InvalidAmount();
    error InvalidFeeBps();

    uint256 internal constant BPS_DENOMINATOR = 10_000;
    uint256 internal constant TRADE_FEE_BPS = 20; // 0.20%, pending ratification
    uint256 internal constant LOAN_FEE_BPS = 50; // 0.50%, pending ratification

    function fee(uint256 amount, uint256 bps) internal pure returns (uint256) {
        if (amount > type(uint128).max) revert InvalidAmount();
        if (bps > BPS_DENOMINATOR) revert InvalidFeeBps();
        return (amount * bps) / BPS_DENOMINATOR;
    }
}
