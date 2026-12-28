// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Protocol fee arithmetic. Mirrors shared/src/fees.ts. Rounds down.
/// @dev Trade fees are paid in the settlement currency (USDT for the supported
///      pairs): tokenIn on BUY, tokenOut on SELL. Never in a tokenized security.
library ProtocolFeesV1 {
    error InvalidAmount();
    error InvalidFeeBps();
    error FeeExceedsMax();
    error InsufficientOutput();
    error InvalidTreasury();

    uint256 internal constant BPS_DENOMINATOR = 10_000;
    uint256 internal constant TRADE_FEE_BPS = 20; // 0.20%, approved in M00-R1
    uint256 internal constant LOAN_FEE_BPS = 50; // 0.50%, approved in M00-R1

    /// @notice Call it wherever the treasury is set: in the constructor and in any setter.
    /// @dev The treasury is configuration, supplied at deployment. This library names
    ///      no address. Only an execution may read it, never a refund.
    function requireTreasury(address treasury, address factory, address settlementToken)
        internal
        pure
    {
        if (treasury == address(0) || treasury == factory || treasury == settlementToken) {
            revert InvalidTreasury();
        }
    }

    function fee(uint256 amount, uint256 bps) internal pure returns (uint256) {
        if (amount > type(uint128).max) revert InvalidAmount();
        if (bps > BPS_DENOMINATOR) revert InvalidFeeBps();
        return (amount * bps) / BPS_DENOMINATOR;
    }

    /// @notice BUY: a fixed fee on exactInput. A ceiling below it can never execute.
    function buyFee(uint256 exactInput, uint256 maxFee) internal pure returns (uint256 amount) {
        amount = fee(exactInput, TRADE_FEE_BPS);
        if (amount > maxFee) revert FeeExceedsMax();
    }

    /// @notice SELL: min(calculated fee, maxFee) from the measured gross output.
    /// @dev Capping instead of reverting means a better price never fails an order.
    /// @return amount the protocol fee
    /// @return net what the recipient receives, never below minOutput
    function sellFee(uint256 grossOutput, uint256 maxFee, uint256 minOutput)
        internal
        pure
        returns (uint256 amount, uint256 net)
    {
        amount = fee(grossOutput, TRADE_FEE_BPS);
        if (amount > maxFee) amount = maxFee;
        if (amount > grossOutput || grossOutput - amount < minOutput) revert InsufficientOutput();
        net = grossOutput - amount;
    }

    /// @notice The loan fee is deducted from the disbursement. The borrower owes
    ///         `principal` in full, plus market interest, waived or not.
    function loanDisbursement(uint256 principal, uint256 bps, bool waived)
        internal
        pure
        returns (uint256 amount, uint256 net)
    {
        if (principal == 0) revert InvalidAmount();
        amount = fee(principal, bps);
        if (waived) amount = 0;
        net = principal - amount;
    }
}
