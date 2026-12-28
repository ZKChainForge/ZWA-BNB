// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IBorrowerRegistryV2} from "@zwa/shared/ICreditSourcesV2.sol";
import {BorrowerFixture} from "./BorrowerFixture.sol";

/// @notice Every borrower registry must pass this suite. PROVISIONAL until A02.
abstract contract BorrowerRegistryConformance is BorrowerFixture {
    function test_ConsentDigestIsTheDocumentedOne() public {
        address account = makeAddr("alice");
        bytes32 inner = keccak256(
            abi.encode(
                keccak256(
                    "ZWABorrowerConsentV2(uint256 chainId,address registry,address account,bytes32 borrowerCommitment,uint64 consentExpiry)"
                ),
                block.chainid,
                address(registry),
                account,
                ALICE,
                T0
            )
        );
        assertEq(
            registry.consentDigest(account, ALICE, T0),
            keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", inner))
        );
    }

    function test_OnlyTheAuthorityEnrollsLinksAndSuspends() public {
        (address account, bytes memory signature) = _consent("alice", ALICE, T0 + 60);
        vm.expectRevert(IBorrowerRegistryV2.Unauthorized.selector);
        vm.prank(account);
        registry.enroll(account, ALICE, T0 + 60, signature);
        _enroll("alice", ALICE);
        (address second, bytes memory other) = _consent("alice 2", ALICE, T0 + 60);
        vm.expectRevert(IBorrowerRegistryV2.Unauthorized.selector);
        vm.prank(second);
        registry.linkAccount(second, ALICE, T0 + 60, other);
        vm.expectRevert(IBorrowerRegistryV2.Unauthorized.selector);
        vm.prank(account);
        registry.setSuspended(ALICE, false);
    }

    /// @dev A new enrollment would start an empty history and hide a default.
    function test_EnrollingAgainCannotResetAHistory() public {
        address account = _enroll("alice", ALICE);
        (, bytes memory signature) = _consent("alice", BOB, T0 + 60);
        vm.startPrank(authority);
        vm.expectRevert(IBorrowerRegistryV2.AccountAlreadyLinked.selector);
        registry.enroll(account, BOB, T0 + 60, signature);
        vm.stopPrank();
        assertEq(registry.commitmentOf(account), ALICE);

        _enroll("bob", BOB);
        vm.expectRevert(IBorrowerRegistryV2.AccountAlreadyLinked.selector);
        vm.prank(authority);
        registry.linkAccount(account, BOB, T0 + 60, signature);
        assertEq(registry.commitmentOf(account), ALICE);

        // Another account cannot claim the commitment as a new borrower either.
        (address second, bytes memory other) = _consent("alice 2", ALICE, T0 + 60);
        vm.expectRevert(IBorrowerRegistryV2.CommitmentAlreadyEnrolled.selector);
        vm.prank(authority);
        registry.enroll(second, ALICE, T0 + 60, other);
    }

    function test_EveryAccountMustConsent() public {
        _enroll("alice", ALICE);
        (address victim, bytes memory forBob) = _consent("victim", BOB, T0 + 60);
        (, bytes memory byOther) = _consent("alice", ALICE, T0 + 60);
        vm.startPrank(authority);
        vm.expectRevert(IBorrowerRegistryV2.InvalidConsent.selector); // other commitment
        registry.linkAccount(victim, ALICE, T0 + 60, forBob);
        vm.expectRevert(IBorrowerRegistryV2.InvalidConsent.selector); // other signer
        registry.linkAccount(victim, ALICE, T0 + 60, byOther);
        vm.expectRevert(IBorrowerRegistryV2.InvalidConsent.selector); // empty
        registry.linkAccount(victim, ALICE, T0 + 60, "");
        vm.stopPrank();
        assertEq(registry.commitmentOf(victim), 0);

        (, bytes memory good) = _consent("victim", ALICE, T0 + 60);
        vm.warp(T0 + 61);
        vm.expectRevert(IBorrowerRegistryV2.ConsentExpired.selector);
        vm.prank(authority);
        registry.linkAccount(victim, ALICE, T0 + 60, good);
        vm.warp(T0 + 60);
        vm.prank(authority);
        registry.linkAccount(victim, ALICE, T0 + 60, good);
        assertEq(registry.commitmentOf(victim), ALICE);
    }

    function test_InvalidIdentities() public {
        (address account, bytes memory signature) = _consent("alice", 0, T0 + 60);
        vm.startPrank(authority);
        vm.expectRevert(IBorrowerRegistryV2.InvalidCommitment.selector);
        registry.enroll(account, 0, T0 + 60, signature);
        vm.expectRevert(IBorrowerRegistryV2.UnknownCommitment.selector);
        registry.linkAccount(account, ALICE, T0 + 60, signature);
        vm.expectRevert(IBorrowerRegistryV2.UnknownCommitment.selector);
        registry.setSuspended(ALICE, true);
        // ecrecover answers address(0) for garbage: it must not enroll that account.
        vm.expectRevert(IBorrowerRegistryV2.InvalidAccount.selector);
        registry.enroll(address(0), ALICE, T0 + 60, new bytes(65));
        vm.stopPrank();
        assertFalse(registry.isActive(0));
        assertFalse(registry.isActive(ALICE));
    }

    function test_SuspensionKeepsTheMapping() public {
        address account = _enroll("alice", ALICE);
        assertTrue(registry.isActive(ALICE));
        vm.prank(authority);
        registry.setSuspended(ALICE, true);
        assertFalse(registry.isActive(ALICE));
        assertEq(registry.commitmentOf(account), ALICE);
        vm.prank(authority);
        registry.setSuspended(ALICE, false);
        assertTrue(registry.isActive(ALICE));
    }
}
