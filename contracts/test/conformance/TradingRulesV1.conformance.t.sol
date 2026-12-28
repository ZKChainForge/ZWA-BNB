// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {OrderV1, OrderV1Lib} from "@zwa/shared/OrderV1.sol";
import {OrderPolicyV1} from "@zwa/shared/OrderPolicyV1.sol";
import {ProtocolFeesV1} from "@zwa/shared/ProtocolFeesV1.sol";
import {IEligibilityVerifierV1} from "@zwa/shared/IEligibilityVerifierV1.sol";
import {IOrderFactoryV1} from "@zwa/shared/IOrderFactoryV1.sol";
import {IRootRegistryV1} from "@zwa/shared/IRootRegistryV1.sol";
import {IRootRegistryAdminV1} from "@zwa/shared/IRootRegistryAdminV1.sol";
import {RootRegistryConformance} from "./suites/RootRegistryConformance.sol";
import {TestRootRegistry} from "./reference/TestRootRegistry.sol";
import {ITestAdapter, TestOrderFactory} from "./reference/TestOrderFactory.sol";

contract TestRootRegistryConformanceTest is RootRegistryConformance {
    function _deploy(address credentials, address policies, address guardian_)
        internal
        override
        returns (IRootRegistryAdminV1)
    {
        return new TestRootRegistry(credentials, policies, guardian_);
    }
}

contract TradingHarness {
    function fee(uint256 amount, uint256 bps) external pure returns (uint256) {
        return ProtocolFeesV1.fee(amount, bps);
    }

    function buyFee(uint256 input, uint256 maxFee) external pure returns (uint256) {
        return ProtocolFeesV1.buyFee(input, maxFee);
    }

    function sellFee(uint256 gross, uint256 maxFee, uint256 minOutput)
        external
        pure
        returns (uint256, uint256)
    {
        return ProtocolFeesV1.sellFee(gross, maxFee, minOutput);
    }

    function loan(uint256 principal, uint256 bps, bool waived)
        external
        pure
        returns (uint256, uint256)
    {
        return ProtocolFeesV1.loanDisbursement(principal, bps, waived);
    }

    function requireTreasury(address treasury, address factory, address token) external pure {
        ProtocolFeesV1.requireTreasury(treasury, factory, token);
    }

    function requireIssuable(OrderV1 calldata o, uint256 timestamp) external pure {
        OrderPolicyV1.requireIssuable(o, timestamp);
    }

    function requireExecutable(
        OrderV1 calldata o,
        uint256 chainId,
        address factory,
        uint256 timestamp,
        bool executed
    ) external pure {
        OrderPolicyV1.requireExecutable(o, chainId, factory, timestamp, executed);
    }

    function requireRefundable(
        OrderV1 calldata o,
        uint256 chainId,
        address factory,
        uint256 timestamp,
        bool executed
    ) external pure returns (address) {
        return OrderPolicyV1.requireRefundable(o, chainId, factory, timestamp, executed);
    }
}

abstract contract VectorReader is Test {
    function _at(string memory list, uint256 i, string memory key)
        internal
        pure
        returns (string memory)
    {
        return string.concat(".", list, "[", vm.toString(i), "]", key);
    }

    function _order(string memory json, string memory p) internal pure returns (OrderV1 memory o) {
        o.chainId = vm.parseJsonUint(json, string.concat(p, ".chainId"));
        o.factory = vm.parseJsonAddress(json, string.concat(p, ".factory"));
        o.direction = uint8(vm.parseJsonUint(json, string.concat(p, ".direction")));
        o.tokenIn = vm.parseJsonAddress(json, string.concat(p, ".tokenIn"));
        o.tokenOut = vm.parseJsonAddress(json, string.concat(p, ".tokenOut"));
        o.exactInput = vm.parseJsonUint(json, string.concat(p, ".exactInput"));
        o.minOutput = vm.parseJsonUint(json, string.concat(p, ".minOutput"));
        o.maxFee = vm.parseJsonUint(json, string.concat(p, ".maxFee"));
        o.recipient = vm.parseJsonAddress(json, string.concat(p, ".recipient"));
        o.refundTo = vm.parseJsonAddress(json, string.concat(p, ".refundTo"));
        o.expiry = uint64(vm.parseJsonUint(json, string.concat(p, ".expiry")));
        o.nonce = vm.parseJsonBytes32(json, string.concat(p, ".nonce"));
        o.policyRoot = vm.parseJsonUint(json, string.concat(p, ".policyRoot"));
        o.policyVersion = uint64(vm.parseJsonUint(json, string.concat(p, ".policyVersion")));
    }

    function _expect(string memory json, string memory path) internal returns (bool fails) {
        string memory name = vm.parseJsonString(json, path);
        fails = bytes(name).length != 0;
        if (fails) vm.expectRevert(bytes4(keccak256(bytes(string.concat(name, "()")))));
    }
}

/// @notice Fees, clock rules and frozen selectors. Vikram must keep it passing unmodified.
contract TradingRulesV1ConformanceTest is VectorReader {
    TradingHarness internal h;
    string internal fees;
    string internal policy;

    function setUp() public {
        h = new TradingHarness();
        fees = vm.readFile("shared/vectors/fee-application-v1.json");
        policy = vm.readFile("shared/vectors/order-policy-v1.json");
    }

    // ---------------------------------------------------------------- fees

    function test_FeeVectors() public view {
        string memory f = vm.readFile("shared/vectors/fees-v1.json");
        assertEq(ProtocolFeesV1.TRADE_FEE_BPS, vm.parseJsonUint(f, ".tradeFeeBps"));
        assertEq(ProtocolFeesV1.LOAN_FEE_BPS, vm.parseJsonUint(f, ".loanFeeBps"));
        uint256 i;
        for (; vm.keyExistsJson(f, _at("cases", i, "")); i++) {
            uint256 got = h.fee(
                vm.parseJsonUint(f, _at("cases", i, ".amount")),
                vm.parseJsonUint(f, _at("cases", i, ".bps"))
            );
            assertEq(got, vm.parseJsonUint(f, _at("cases", i, ".fee")));
        }
        assertEq(i, 8);
    }

    function test_FeeBoundsRevert() public {
        vm.expectRevert(ProtocolFeesV1.InvalidAmount.selector);
        h.fee(uint256(type(uint128).max) + 1, 50);
        vm.expectRevert(ProtocolFeesV1.InvalidAmount.selector);
        h.fee(type(uint256).max, 50);
        vm.expectRevert(ProtocolFeesV1.InvalidFeeBps.selector);
        h.fee(1, 10_001);
        vm.expectRevert(ProtocolFeesV1.InvalidAmount.selector);
        h.loan(0, 50, false);
    }

    function test_TreasuryMustBeADedicatedAddress() public {
        address treasury = makeAddr("treasury");
        address factory = makeAddr("factory");
        address token = makeAddr("token");
        h.requireTreasury(treasury, factory, token);
        address[3] memory wrong = [address(0), factory, token];
        for (uint256 i = 0; i < wrong.length; i++) {
            vm.expectRevert(ProtocolFeesV1.InvalidTreasury.selector);
            h.requireTreasury(wrong[i], factory, token);
        }
    }

    function test_BuyFeeMustFitTheCeiling() public {
        assertEq(h.buyFee(100 ether, 0.2 ether), 0.2 ether);
        vm.expectRevert(ProtocolFeesV1.FeeExceedsMax.selector);
        h.buyFee(100 ether, 0.2 ether - 1);
    }

    function test_SellVectors() public {
        uint256 maxFee = vm.parseJsonUint(fees, ".sellOrder.maxFee");
        uint256 minOutput = vm.parseJsonUint(fees, ".sellOrder.minOutput");
        uint256 i;
        for (; vm.keyExistsJson(fees, _at("sell", i, "")); i++) {
            uint256 gross = vm.parseJsonUint(fees, _at("sell", i, ".gross"));
            bool fails = _expect(fees, _at("sell", i, ".error"));
            (uint256 fee, uint256 net) = h.sellFee(gross, maxFee, minOutput);
            if (fails) continue;
            assertEq(fee, vm.parseJsonUint(fees, _at("sell", i, ".fee")));
            assertEq(net, vm.parseJsonUint(fees, _at("sell", i, ".net")));
        }
        assertEq(i, 8);
    }

    function test_LoanDisbursementVectors() public view {
        uint256 i;
        for (; vm.keyExistsJson(fees, _at("loan", i, "")); i++) {
            (uint256 fee, uint256 net) = h.loan(
                vm.parseJsonUint(fees, _at("loan", i, ".principal")),
                ProtocolFeesV1.LOAN_FEE_BPS,
                vm.parseJsonBool(fees, _at("loan", i, ".waived"))
            );
            assertEq(fee, vm.parseJsonUint(fees, _at("loan", i, ".fee")));
            assertEq(net, vm.parseJsonUint(fees, _at("loan", i, ".net")));
        }
        assertEq(i, 6);
    }

    /// @dev Finding M6: a better price must never fail an order or pay the seller less.
    function testFuzz_ABetterPriceNeverHurtsTheSeller(
        uint128 gross,
        uint128 improvement,
        uint128 minOutput,
        uint128 maxFee
    ) public view {
        gross = uint128(bound(gross, 1, type(uint128).max - 1));
        improvement = uint128(bound(improvement, 0, type(uint128).max - gross));
        uint256 worstNet = gross - h.fee(gross, 20);
        minOutput = uint128(bound(minOutput, 0, worstNet));
        (uint256 fee, uint256 net) = h.sellFee(gross, maxFee, minOutput);
        (uint256 betterFee, uint256 betterNet) =
            h.sellFee(uint256(gross) + improvement, maxFee, minOutput);
        assertGe(betterNet, net);
        assertLe(betterFee, maxFee);
        assertEq(fee + net, gross);
        assertEq(betterFee + betterNet, uint256(gross) + improvement);
        assertGe(net, minOutput);
    }

    function testFuzz_FeeNeverExceedsAmountOrOverflows(uint128 amount, uint16 bps) public view {
        bps = uint16(bound(bps, 0, 10_000));
        uint256 got = h.fee(amount, bps);
        assertLe(got, amount);
        assertEq(got, uint256(amount) * bps / 10_000);
    }

    function testFuzz_LoanDisbursementAddsUp(uint128 principal, bool waived) public view {
        vm.assume(principal != 0);
        (uint256 fee, uint256 net) = h.loan(principal, 50, waived);
        assertEq(fee + net, principal);
        if (waived) assertEq(fee, 0);
    }

    // --------------------------------------------------------------- clock

    function test_IssueVectors() public {
        assertEq(OrderPolicyV1.MAX_LIFETIME, vm.parseJsonUint(policy, ".maxLifetimeSeconds"));
        assertEq(OrderPolicyV1.MIN_LIFETIME, vm.parseJsonUint(policy, ".minLifetimeSeconds"));
        uint256 now_ = vm.parseJsonUint(policy, ".now");
        uint256 i;
        for (; vm.keyExistsJson(policy, _at("issue", i, "")); i++) {
            OrderV1 memory o = _order(policy, _at("issue", i, ".order"));
            _expect(policy, _at("issue", i, ".error"));
            h.requireIssuable(o, now_);
        }
        assertEq(i, 13);
    }

    function test_ClockVectors() public {
        OrderV1 memory o = _order(policy, ".clockOrder");
        uint256 i;
        for (; vm.keyExistsJson(policy, _at("clock", i, "")); i++) {
            uint256 now_ = vm.parseJsonUint(policy, _at("clock", i, ".now"));
            uint256 chainId = vm.parseJsonUint(policy, _at("clock", i, ".chainId"));
            address factory = vm.parseJsonAddress(policy, _at("clock", i, ".factory"));
            bool executed = vm.parseJsonBool(policy, _at("clock", i, ".executed"));
            _expect(policy, _at("clock", i, ".execute"));
            h.requireExecutable(o, chainId, factory, now_, executed);
            bool fails = _expect(policy, _at("clock", i, ".refund"));
            address to = h.requireRefundable(o, chainId, factory, now_, executed);
            if (!fails) assertEq(to, o.refundTo);
        }
        assertEq(i, 7);
    }

    /// @dev No moment exists at which an unexecuted order can do both or neither.
    function testFuzz_ExecuteAndRefundNeverOverlap(uint64 expiry, uint256 timestamp) public view {
        OrderV1 memory o = _order(policy, ".clockOrder");
        o.expiry = uint64(bound(expiry, 1, type(uint64).max));
        (bool canExecute,) = address(h)
            .staticcall(
                abi.encodeCall(h.requireExecutable, (o, o.chainId, o.factory, timestamp, false))
            );
        (bool canRefund,) = address(h)
            .staticcall(
                abi.encodeCall(h.requireRefundable, (o, o.chainId, o.factory, timestamp, false))
            );
        assertTrue(canExecute != canRefund);
    }

    // ----------------------------------------------------------- selectors

    /// @dev The funding gate compares the verifier's answer with this selector.
    function test_GateVectorMatchesTheVerifierInterface() public view {
        string memory gate = vm.readFile("shared/vectors/funding-gate-v1.json");
        bytes4 selector = IEligibilityVerifierV1.verifyEligibility.selector;
        string memory signature = vm.parseJsonString(gate, ".verifyEligibilitySignature");
        assertEq(selector, bytes4(keccak256(bytes(signature))));
        assertEq(abi.encodePacked(selector), vm.parseJsonBytes(gate, ".verifyEligibilitySelector"));
        assertEq(
            vm.parseJsonUint(gate, ".minQuoteRemainingSeconds")
                + vm.parseJsonUint(gate, ".minSettlementSeconds"),
            OrderPolicyV1.MIN_LIFETIME
        );
    }

    /// @dev Selectors are part of the frozen ABI.
    function test_FrozenSelectors() public pure {
        string memory order =
            "(uint256,address,uint8,address,address,uint256,uint256,uint256,address,address,uint64,bytes32,uint256,uint64)";
        assertEq(
            IEligibilityVerifierV1.verifyEligibility.selector,
            bytes4(keccak256(bytes(string.concat("verifyEligibility(", order, ",uint256,bytes)"))))
        );
        assertEq(
            IRootRegistryV1.isPolicyAuthorized.selector,
            bytes4(keccak256("isPolicyAuthorized(uint256,uint64)"))
        );
        assertEq(
            IRootRegistryV1.credentialRootAcceptedUntil.selector,
            bytes4(keccak256("credentialRootAcceptedUntil(uint256)"))
        );
        assertEq(
            IOrderFactoryV1.execute.selector,
            bytes4(keccak256(bytes(string.concat("execute(", order, ",uint256,bytes)"))))
        );
        assertEq(
            IOrderFactoryV1.refund.selector,
            bytes4(keccak256(bytes(string.concat("refund(", order, ")"))))
        );
    }
}

contract TestToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => bool) public blocked;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    /// @dev Models an asset issuer that restricts an address.
    function setBlocked(address who, bool yes) external {
        blocked[who] = yes;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        require(!blocked[to] && !blocked[msg.sender], "issuer restriction");
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract TestAdapter is ITestAdapter {
    bool public broken;

    function setBroken(bool yes) external {
        broken = yes;
    }

    function swap(OrderV1 calldata o) external view returns (uint256) {
        require(!broken, "adapter broken");
        return o.minOutput * 2;
    }
}

/// @dev CHECKS NO PROOF. Answers as an adapter would, or fails in a chosen way.
contract TestVerifier is IEligibilityVerifierV1 {
    enum Mode {
        ACCEPT,
        REJECT,
        WRONG_ANSWER,
        BURN_GAS
    }
    Mode public mode;

    function setMode(Mode mode_) external {
        mode = mode_;
    }

    function verifyEligibility(OrderV1 calldata, uint256, bytes calldata)
        external
        view
        returns (bytes4)
    {
        if (mode == Mode.REJECT) revert InvalidProof();
        if (mode == Mode.WRONG_ANSWER) return 0xffffffff;
        while (mode == Mode.BURN_GAS) {}
        return IEligibilityVerifierV1.verifyEligibility.selector;
    }

    function verificationKeyHash() external pure returns (bytes32) {
        return keccak256("no key exists");
    }
}

/// @notice Finding M2: what may block an execution must never block a refund.
contract RefundIndependenceTest is VectorReader {
    TestOrderFactory internal factory;
    TestRootRegistry internal registry;
    TestAdapter internal adapter;
    TestVerifier internal verifier;
    TestToken internal tokenIn;
    OrderV1 internal order;
    uint256 internal constant CREDENTIAL_ROOT = 777;

    function setUp() public {
        vm.chainId(97);
        registry = new TestRootRegistry(address(this), address(this), address(this));
        factory = new TestOrderFactory(registry);
        adapter = new TestAdapter();
        tokenIn = new TestToken();
        factory.set(adapter, false);
        verifier = new TestVerifier();
        factory.setVerifier(verifier);

        order = _order(vm.readFile("shared/vectors/order-policy-v1.json"), ".clockOrder");
        order.factory = address(factory);
        order.tokenIn = address(tokenIn);
        vm.warp(order.expiry - 1 hours);
        factory.allow(order.tokenIn, true);
        factory.allow(order.tokenOut, true);
        registry.publishCredentialRoot(CREDENTIAL_ROOT, 1, order.expiry + 1 days, 0);
        registry.publishPolicyRoot(order.policyRoot, 1, order.expiry + 1 days);
        order.policyVersion = 1;
        // The customer pays a plain address. Nothing is deployed there.
        tokenIn.mint(factory.orderAddress(order), order.exactInput);
        assertEq(factory.orderAddress(order).code.length, 0);
    }

    function _breakEverything() internal {
        registry.retireCredentialRootsThrough(1, "compromised");
        registry.retirePolicyRoot(1, "withdrawn");
        factory.allow(order.tokenIn, false);
        factory.allow(order.tokenOut, false);
        adapter.setBroken(true);
        factory.set(adapter, true);
        factory.setVerifier(IEligibilityVerifierV1(makeAddr("no code here")));
    }

    function test_EachFailureStopsExecutionButNotTheRefund() public {
        uint256 clean = vm.snapshotState();
        for (uint256 i = 0; i < 10; i++) {
            if (i == 0) registry.retireCredentialRootsThrough(1, "x");
            else if (i == 1) registry.retirePolicyRoot(1, "x");
            else if (i == 2) factory.allow(order.tokenIn, false);
            else if (i == 3) factory.allow(order.tokenOut, false);
            else if (i == 4) adapter.setBroken(true);
            else if (i == 5) factory.set(adapter, true);
            else if (i == 6) factory.setVerifier(IEligibilityVerifierV1(makeAddr("no code")));
            else verifier.setMode(TestVerifier.Mode(i - 6));
            vm.expectRevert();
            factory.execute{gas: 2_000_000}(order, CREDENTIAL_ROOT, "");
            assertEq(tokenIn.balanceOf(factory.orderAddress(order)), order.exactInput);
            vm.warp(uint256(order.expiry) + 1);
            assertEq(factory.refund(order), order.exactInput);
            assertEq(tokenIn.balanceOf(order.refundTo), order.exactInput);
            vm.revertToState(clean);
        }
        assertGt(factory.execute(order, CREDENTIAL_ROOT, ""), order.minOutput);
    }

    function test_RefundOfAPrefundedAddressWithEverythingBroken() public {
        _breakEverything();
        vm.expectRevert(OrderPolicyV1.RefundNotOpen.selector);
        factory.refund(order);
        vm.warp(uint256(order.expiry) + 1);
        vm.prank(makeAddr("anyone"));
        assertEq(factory.refund(order), order.exactInput);
        assertEq(tokenIn.balanceOf(order.refundTo), order.exactInput);
        // Money that arrives later goes to the same place.
        tokenIn.mint(factory.orderAddress(order), 5);
        assertEq(factory.refund(order), 5);
        assertEq(tokenIn.balanceOf(order.refundTo), order.exactInput + 5);
    }

    /// @dev An order nobody should have issued must not lock its funds either.
    function test_OrdersThatCouldNotBeIssuedAreStillRefundable() public {
        order.expiry = uint64(block.timestamp + 30 days);
        order.maxFee = 0;
        vm.expectRevert(OrderPolicyV1.ExpiryTooFar.selector);
        this.requireIssuable(order);
        tokenIn.mint(factory.orderAddress(order), 7);
        vm.warp(uint256(order.expiry) + 1);
        assertEq(factory.refund(order), 7);
    }

    function requireIssuable(OrderV1 calldata o) external view {
        OrderPolicyV1.requireIssuable(o, block.timestamp);
    }

    function test_ExecutionIsRecordedForEver() public {
        factory.execute(order, CREDENTIAL_ROOT, "");
        bytes32 id = OrderV1Lib.commitment(order);
        assertEq(factory.executedAt(id), block.timestamp);
        // New money at an address that looks unused must not enable a second
        // execution. A contract destroyed in its creation transaction leaves no
        // code and no nonce, so both are cleared here.
        tokenIn.mint(factory.orderAddress(order), order.exactInput);
        vm.etch(factory.orderAddress(order), "");
        vm.resetNonce(factory.orderAddress(order));
        vm.expectRevert(OrderPolicyV1.AlreadyExecuted.selector);
        factory.execute(order, CREDENTIAL_ROOT, "");
        assertEq(factory.refund(order), order.exactInput);
        assertNotEq(factory.executedAt(id), 0);
    }

    function test_ChangedRefundAddressIsAnotherOrder() public {
        address real = factory.orderAddress(order);
        vm.warp(uint256(order.expiry) + 1);
        order.refundTo = makeAddr("attacker");
        assertNotEq(factory.orderAddress(order), real);
        assertEq(factory.refund(order), 0);
        assertEq(tokenIn.balanceOf(real), order.exactInput);
    }

    /// @dev Documented limit: ZWA adds no path around an asset issuer's restriction.
    function test_IssuerRestrictionHoldsTheRefundUntilItIsLifted() public {
        tokenIn.setBlocked(order.refundTo, true);
        vm.warp(uint256(order.expiry) + 1);
        vm.expectRevert();
        factory.refund(order);
        assertEq(tokenIn.balanceOf(factory.orderAddress(order)), order.exactInput);
        tokenIn.setBlocked(order.refundTo, false);
        assertEq(factory.refund(order), order.exactInput);
    }
}
