// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {OrderV1, OrderV1Lib} from "@zwa/shared/OrderV1.sol";
import {OrderAddressV1} from "@zwa/shared/OrderAddressV1.sol";
import {EligibilityInputsV1} from "@zwa/shared/EligibilityInputsV1.sol";

/// @dev External entry points, so that library reverts can be observed.
contract SharedHarness {
    function commitment(OrderV1 calldata o) external pure returns (bytes32) {
        return OrderV1Lib.commitment(o);
    }

    function encode(OrderV1 calldata o) external pure returns (bytes memory) {
        return abi.encode(OrderV1Lib.TYPEHASH, o);
    }

    function requireDomain(OrderV1 calldata o, uint256 chainId, address factory) external pure {
        OrderV1Lib.requireDomain(o, chainId, factory);
    }

    function isExpired(OrderV1 calldata o, uint256 t) external pure returns (bool) {
        return OrderV1Lib.isExpired(o, t);
    }

    function predict(OrderV1 calldata o, bytes32 initCodeHash) external pure returns (address) {
        return OrderAddressV1.predict(o, initCodeHash);
    }

    function pack(OrderV1 calldata o, uint256 root) external pure returns (uint256[6] memory) {
        return EligibilityInputsV1.pack(o, root);
    }
}

/// @dev Performs a real CREATE2. Test-only: this is not an order factory.
contract Create2Probe {
    function deploy(bytes32 salt, bytes calldata initCode) external returns (address deployed) {
        bytes memory code = initCode;
        assembly ("memory-safe") {
            deployed := create2(0, add(code, 0x20), mload(code), salt)
        }
        require(deployed != address(0), "create2 failed");
    }
}

/// @notice Reproduces the shared vectors. Owned by Mahesh; Vikram must keep it passing unmodified.
contract OrderV1ConformanceTest is Test {
    SharedHarness internal h;
    string internal orders;

    uint256 internal constant VALID = 6;
    uint256 internal constant MUTATIONS = 14;

    function setUp() public {
        h = new SharedHarness();
        orders = vm.readFile("shared/vectors/order-v1.json");
    }

    function _at(string memory list, uint256 i, string memory key)
        internal
        pure
        returns (string memory)
    {
        return string.concat(".", list, "[", vm.toString(i), "].", key);
    }

    function _order(string memory list, uint256 i) internal view returns (OrderV1 memory o) {
        string memory p = _at(list, i, "order.");
        o.chainId = vm.parseJsonUint(orders, string.concat(p, "chainId"));
        o.factory = vm.parseJsonAddress(orders, string.concat(p, "factory"));
        o.direction = uint8(vm.parseJsonUint(orders, string.concat(p, "direction")));
        o.tokenIn = vm.parseJsonAddress(orders, string.concat(p, "tokenIn"));
        o.tokenOut = vm.parseJsonAddress(orders, string.concat(p, "tokenOut"));
        o.exactInput = vm.parseJsonUint(orders, string.concat(p, "exactInput"));
        o.minOutput = vm.parseJsonUint(orders, string.concat(p, "minOutput"));
        o.maxFee = vm.parseJsonUint(orders, string.concat(p, "maxFee"));
        o.recipient = vm.parseJsonAddress(orders, string.concat(p, "recipient"));
        o.refundTo = vm.parseJsonAddress(orders, string.concat(p, "refundTo"));
        o.expiry = uint64(vm.parseJsonUint(orders, string.concat(p, "expiry")));
        o.nonce = vm.parseJsonBytes32(orders, string.concat(p, "nonce"));
        o.policyRoot = vm.parseJsonUint(orders, string.concat(p, "policyRoot"));
        o.policyVersion = uint64(vm.parseJsonUint(orders, string.concat(p, "policyVersion")));
    }

    function _count(string memory json, string memory list) internal view returns (uint256 n) {
        while (vm.keyExistsJson(json, string.concat(".", list, "[", vm.toString(n), "]"))) n++;
    }

    function test_VectorCountsAreComplete() public view {
        assertEq(_count(orders, "valid"), VALID);
        assertEq(_count(orders, "mutations"), MUTATIONS);
    }

    function test_TypeHashMatches() public view {
        assertEq(OrderV1Lib.TYPEHASH, vm.parseJsonBytes32(orders, ".typeHash"));
        assertEq(OrderV1Lib.TYPEHASH, keccak256(bytes(vm.parseJsonString(orders, ".typeString"))));
    }

    function test_ValidOrdersMatchEncodingAndCommitment() public view {
        for (uint256 i = 0; i < VALID; i++) {
            OrderV1 memory o = _order("valid", i);
            assertEq(h.encode(o), vm.parseJsonBytes(orders, _at("valid", i, "encoded")));
            assertEq(h.commitment(o), vm.parseJsonBytes32(orders, _at("valid", i, "commitment")));
        }
    }

    function test_EveryFieldMutationMatchesAndDiffers() public view {
        bytes32 original = h.commitment(_order("valid", 0));
        for (uint256 i = 0; i < MUTATIONS; i++) {
            bytes32 mutated = h.commitment(_order("mutations", i));
            assertEq(mutated, vm.parseJsonBytes32(orders, _at("mutations", i, "commitment")));
            assertNotEq(mutated, original);
        }
    }

    function test_InvalidOrdersRevertWithTheSharedError() public {
        uint256 total = _count(orders, "invalid");
        uint256 checked;
        for (uint256 i = 0; i < total; i++) {
            if (!vm.parseJsonBool(orders, _at("invalid", i, "solidity"))) continue;
            OrderV1 memory o = _order("invalid", i);
            string memory name = vm.parseJsonString(orders, _at("invalid", i, "expectedError"));
            vm.expectRevert(bytes4(keccak256(bytes(string.concat(name, "()")))));
            h.commitment(o);
            checked++;
        }
        assertEq(total, 25);
        assertEq(checked, 22); // the other 3 cannot be represented in the ABI types
    }

    /// @dev Values wider than their ABI type must be rejected, not truncated.
    function test_DirtyHighBitsAreRejectedByTheDecoder() public view {
        bytes memory good = abi.encodeCall(h.commitment, (_order("valid", 0)));
        (bool ok,) = address(h).staticcall(good);
        assertTrue(ok);
        // Field index => a value one bit too wide for its type.
        uint256[8] memory fields = [uint256(1), 2, 3, 4, 8, 9, 10, 13];
        uint256[8] memory widths = [uint256(160), 8, 160, 160, 160, 160, 64, 64];
        for (uint256 i = 0; i < fields.length; i++) {
            bytes memory bad = bytes.concat(good);
            uint256 offset = 32 + 4 + fields[i] * 32;
            uint256 dirt = 1 << widths[i];
            assembly ("memory-safe") {
                let slot := add(bad, offset)
                mstore(slot, or(mload(slot), dirt))
            }
            (ok,) = address(h).staticcall(bad);
            assertFalse(ok);
        }
    }

    function test_DomainSeparation() public {
        OrderV1 memory o = _order("valid", 0);
        h.requireDomain(o, 97, o.factory);
        vm.expectRevert(OrderV1Lib.WrongChain.selector);
        h.requireDomain(o, 56, o.factory);
        vm.expectRevert(OrderV1Lib.WrongFactory.selector);
        h.requireDomain(o, 97, address(this));
    }

    function test_ExpiryBoundary() public view {
        OrderV1 memory o = _order("valid", 0);
        assertFalse(h.isExpired(o, o.expiry));
        assertTrue(h.isExpired(o, uint256(o.expiry) + 1));
    }

    // ------------------------------------------------------------- CREATE2

    function test_Eip1014PublishedExamples() public view {
        string memory c = vm.readFile("shared/vectors/create2-v1.json");
        assertEq(_count(c, "eip1014"), 6);
        for (uint256 i = 0; i < 6; i++) {
            address got = OrderAddressV1.create2Address(
                vm.parseJsonAddress(c, _at("eip1014", i, "deployer")),
                vm.parseJsonBytes32(c, _at("eip1014", i, "salt")),
                keccak256(vm.parseJsonBytes(c, _at("eip1014", i, "initCode")))
            );
            assertEq(got, vm.parseJsonAddress(c, _at("eip1014", i, "expected")));
        }
    }

    /// @dev Real CREATE2 from the exact factory address in each vector.
    function test_PredictedAddressEqualsRealDeployment() public {
        string memory c = vm.readFile("shared/vectors/create2-v1.json");
        bytes memory initCode = vm.parseJsonBytes(c, ".probeInitCode");
        bytes32 initCodeHash = vm.parseJsonBytes32(c, ".probeInitCodeHash");
        assertEq(keccak256(initCode), initCodeHash);

        bytes memory probe = address(new Create2Probe()).code;
        uint256 deployments;
        for (uint256 i = 0; i < VALID; i++) {
            OrderV1 memory o = _order("valid", i);
            address predicted = vm.parseJsonAddress(c, _at("orders", i, "predicted"));
            assertEq(h.predict(o, initCodeHash), predicted);
            if (uint160(o.factory) < 0x100) continue; // precompile range: cannot host code
            vm.etch(o.factory, probe);
            // Pre-funding a counterfactual address must not disturb deployment.
            vm.deal(predicted, 1 ether);
            address deployed = Create2Probe(o.factory).deploy(h.commitment(o), initCode);
            assertEq(deployed, predicted);
            assertGt(deployed.code.length, 0);
            assertEq(deployed.balance, 1 ether);
            deployments++;
        }
        assertEq(deployments, 5);
    }

    function test_MissingInitCodeIsRejected() public {
        OrderV1 memory o = _order("valid", 0);
        vm.expectRevert(OrderAddressV1.InvalidInitCodeHash.selector);
        h.predict(o, bytes32(0));
        vm.expectRevert(OrderAddressV1.InvalidInitCodeHash.selector);
        h.predict(o, keccak256(""));
    }

    // -------------------------------------------------------- proof inputs

    function test_ProofInputPacking() public view {
        string memory p = vm.readFile("shared/vectors/proof-inputs-v1.json");
        uint256 root = vm.parseJsonUint(p, ".credentialRoot");
        for (uint256 i = 0; i < VALID; i++) {
            OrderV1 memory o = _order("valid", i);
            uint256[6] memory got = h.pack(o, root);
            for (uint256 j = 0; j < 6; j++) {
                string memory path = string.concat(_at("orders", i, "inputs["), vm.toString(j), "]");
                assertEq(got[j], vm.parseJsonUint(p, path));
                assertLt(got[j], OrderV1Lib.BN254_SCALAR_FIELD);
            }
            assertEq(bytes32((got[2] << 128) | got[3]), h.commitment(o));
        }
    }

    function test_InvalidCredentialRootIsRejected() public {
        OrderV1 memory o = _order("valid", 0);
        vm.expectRevert(EligibilityInputsV1.InvalidCredentialRoot.selector);
        h.pack(o, 0);
        vm.expectRevert(EligibilityInputsV1.InvalidCredentialRoot.selector);
        h.pack(o, OrderV1Lib.BN254_SCALAR_FIELD);
    }

    // ---------------------------------------------------------------- fuzz

    function testFuzz_AnyTwoDifferentOrdersDiffer(uint256 seed, uint8 field) public view {
        OrderV1 memory a = _order("valid", 0);
        OrderV1 memory b = _order("valid", 0);
        field = uint8(bound(field, 0, 5));
        uint256 delta = bound(seed, 1, 1e18);
        if (field == 0) b.chainId += delta;
        else if (field == 1) b.exactInput += delta;
        else if (field == 2) b.minOutput += delta;
        else if (field == 3) b.expiry += uint64(delta);
        else if (field == 4) b.nonce = bytes32(uint256(b.nonce) + delta);
        else b.policyVersion += uint64(delta);
        assertNotEq(h.commitment(a), h.commitment(b));
        assertNotEq(h.predict(a, bytes32(uint256(1))), h.predict(b, bytes32(uint256(1))));
    }

    function testFuzz_CommitmentSplitIsLossless(bytes32 digest) public pure {
        uint256 d = uint256(digest);
        uint256 hi = d >> 128;
        uint256 lo = uint256(uint128(d));
        assertEq(bytes32((hi << 128) | lo), digest);
        assertLt(hi, OrderV1Lib.BN254_SCALAR_FIELD);
        assertLt(lo, OrderV1Lib.BN254_SCALAR_FIELD);
    }
}
