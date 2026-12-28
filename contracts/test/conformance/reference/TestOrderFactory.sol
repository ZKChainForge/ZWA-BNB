// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {OrderV1, OrderV1Lib} from "@zwa/shared/OrderV1.sol";
import {OrderAddressV1} from "@zwa/shared/OrderAddressV1.sol";
import {OrderPolicyV1} from "@zwa/shared/OrderPolicyV1.sol";
import {ProtocolFeesV1} from "@zwa/shared/ProtocolFeesV1.sol";
import {IOrderFactoryV1} from "@zwa/shared/IOrderFactoryV1.sol";
import {IRootRegistryV1} from "@zwa/shared/IRootRegistryV1.sol";
import {IEligibilityVerifierV1} from "@zwa/shared/IEligibilityVerifierV1.sol";

interface ITestToken {
    function balanceOf(address) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface ITestAdapter {
    function swap(OrderV1 calldata order) external returns (uint256 grossOutput);
}

/// @dev TEST ONLY. Holds one order's funds and obeys only its deployer.
contract TestOrderAccount {
    address private immutable FACTORY = msg.sender;

    function send(ITestToken token, address to, uint256 amount) external {
        require(msg.sender == FACTORY, "not factory");
        require(token.transfer(to, amount), "transfer failed");
    }
}

/// @notice TEST ONLY. A model with a fake adapter and a test verifier that CHECKS NO
///         PROOF, used to show that the shared refund and execution rules work
///         together. It is not the V03 to V05 contract and must never be deployed.
contract TestOrderFactory is IOrderFactoryV1 {
    IRootRegistryV1 public immutable REGISTRY;
    ITestAdapter public adapter;
    IEligibilityVerifierV1 public verifier;
    bool public paused;
    mapping(address token => bool) public allowed;
    mapping(bytes32 commitment => uint64) public executedAt;

    constructor(IRootRegistryV1 registry) {
        REGISTRY = registry;
    }

    function set(ITestAdapter adapter_, bool paused_) external {
        (adapter, paused) = (adapter_, paused_);
    }

    function setVerifier(IEligibilityVerifierV1 verifier_) external {
        verifier = verifier_;
    }

    function allow(address token, bool yes) external {
        allowed[token] = yes;
    }

    function initCodeHash() public pure returns (bytes32) {
        return keccak256(type(TestOrderAccount).creationCode);
    }

    function orderAddress(OrderV1 calldata order) public pure returns (address) {
        return OrderAddressV1.predict(order, initCodeHash());
    }

    function _account(OrderV1 calldata order) private returns (TestOrderAccount account) {
        account = TestOrderAccount(orderAddress(order));
        if (address(account).code.length == 0) {
            account = new TestOrderAccount{salt: OrderV1Lib.commitment(order)}();
        }
    }

    function execute(OrderV1 calldata order, uint256 credentialRoot, bytes calldata proof)
        external
        returns (uint256 amountOut)
    {
        bytes32 id = OrderV1Lib.commitment(order);
        OrderPolicyV1.requireExecutable(
            order, block.chainid, address(this), block.timestamp, executedAt[id] != 0
        );
        require(!paused && allowed[order.tokenIn] && allowed[order.tokenOut], "market closed");
        require(REGISTRY.isPolicyAuthorized(order.policyRoot, order.policyVersion), "policy");
        uint64 until = REGISTRY.credentialRootAcceptedUntil(credentialRoot);
        require(until != 0 && block.timestamp <= until, "credential root");
        executedAt[id] = uint64(block.timestamp); // before any external call
        require(
            verifier.verifyEligibility(order, credentialRoot, proof)
                == IEligibilityVerifierV1.verifyEligibility.selector,
            "proof"
        );
        uint256 fee;
        TestOrderAccount account = _account(order);
        account.send(ITestToken(order.tokenIn), address(adapter), order.exactInput);
        (fee, amountOut) =
            ProtocolFeesV1.sellFee(adapter.swap(order), order.maxFee, order.minOutput);
        emit OrderExecuted(id, address(account), order.recipient, order.exactInput, amountOut, fee);
    }

    function refund(OrderV1 calldata order) external returns (uint256 amount) {
        bytes32 id = OrderV1Lib.commitment(order);
        address to = OrderPolicyV1.requireRefundable(
            order, block.chainid, address(this), block.timestamp, executedAt[id] != 0
        );
        TestOrderAccount account = _account(order);
        amount = ITestToken(order.tokenIn).balanceOf(address(account));
        account.send(ITestToken(order.tokenIn), to, amount);
        emit OrderRefunded(id, address(account), to, amount);
    }
}
