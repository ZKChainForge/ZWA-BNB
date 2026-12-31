// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IRootRegistryAdminV1} from "@zwa/shared/IRootRegistryAdminV1.sol";
import {RootRegistryConformance} from "../conformance/suites/RootRegistryConformance.sol";
import {RootRegistryV1} from "../../src/registry/RootRegistryV1.sol";

/// @dev Runs the unchanged conformance suite against Vikram's V02 implementation.
contract VikramRootRegistryConformanceTest is RootRegistryConformance {
    function _deploy(address credentials, address policies, address guardian_)
        internal
        override
        returns (IRootRegistryAdminV1)
    {
        return new RootRegistryV1(credentials, policies, guardian_);
    }
}
