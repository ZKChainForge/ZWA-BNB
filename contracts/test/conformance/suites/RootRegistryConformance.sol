// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IRootRegistryAdminV1} from "@zwa/shared/IRootRegistryAdminV1.sol";

/// @notice Every root registry must pass this suite unmodified.
///         Vikram (V02): inherit it and implement `_deploy` with the real contract.
abstract contract RootRegistryConformance is Test {
    IRootRegistryAdminV1 internal registry;
    address internal credentialPublisher = makeAddr("credential publisher");
    address internal policyPublisher = makeAddr("policy publisher");
    address internal guardian = makeAddr("guardian");

    uint256 internal constant ROOT = 1000;
    uint256 internal constant BN254 =
        21888242871839275222246405745257275088548364400416034343698204186575808495617;
    bytes32 internal constant REASON = "credential revoked";
    uint64 internal constant T0 = 1_800_000_000;
    uint64 internal constant LIFE = 7 days;

    function _deploy(address credentials, address policies, address guardian_)
        internal
        virtual
        returns (IRootRegistryAdminV1);

    function setUp() public virtual {
        vm.warp(T0);
        registry = _deploy(credentialPublisher, policyPublisher, guardian);
    }

    function _add(uint64 version, uint64 grace) internal {
        vm.prank(credentialPublisher);
        registry.publishCredentialRoot(
            ROOT + version, version, uint64(block.timestamp) + LIFE, grace
        );
    }

    function _revoke(uint64 version) internal {
        vm.prank(credentialPublisher);
        registry.publishCredentialRootWithRevocation(
            ROOT + version, version, uint64(block.timestamp) + LIFE, REASON
        );
    }

    function _policy(uint64 version) internal {
        vm.prank(policyPublisher);
        registry.publishPolicyRoot(ROOT + version, version, uint64(block.timestamp) + LIFE);
    }

    /// @dev The acceptance rule every consumer must apply.
    function _accepted(uint64 version) internal view returns (bool) {
        uint64 until = registry.credentialRootAcceptedUntil(ROOT + version);
        return until != 0 && block.timestamp <= until;
    }

    function test_UnknownRootsAreNeverAccepted() public {
        assertEq(registry.credentialRootAcceptedUntil(0), 0);
        assertEq(registry.credentialRootAcceptedUntil(ROOT), 0);
        assertFalse(registry.isPolicyAuthorized(0, 0));
        assertFalse(registry.isPolicyAuthorized(ROOT, 1));
        _add(1, 0);
        assertEq(registry.credentialRootAcceptedUntil(0), 0);
        assertFalse(registry.isPolicyAuthorized(ROOT + 1, 1), "credential root used as policy");
    }

    function test_CurrentRootIsAcceptedUntilItsOwnExpiry() public {
        _add(1, 0);
        assertEq(registry.credentialRootAcceptedUntil(ROOT + 1), T0 + LIFE);
        (uint256 root, uint64 version, uint64 expiresAt) = registry.currentCredentialRoot();
        assertEq(root, ROOT + 1);
        assertEq(version, 1);
        assertEq(expiresAt, T0 + LIFE);
        vm.warp(T0 + LIFE);
        assertTrue(_accepted(1));
        vm.warp(T0 + LIFE + 1);
        assertFalse(_accepted(1));
    }

    function test_DefaultRotationHasNoGrace() public {
        _add(1, 0);
        vm.expectEmit(address(registry));
        emit IRootRegistryAdminV1.CredentialRootPublished(ROOT + 2, 2, T0 + LIFE, ROOT + 1, 0);
        _add(2, 0);
        assertFalse(_accepted(1));
        assertTrue(_accepted(2));
    }

    function test_GraceBoundary() public {
        _add(1, 0);
        uint64 grace = registry.MAX_GRACE();
        assertEq(grace, 1 hours);
        _add(2, grace);
        assertEq(registry.credentialRootAcceptedUntil(ROOT + 1), T0 + grace);
        vm.warp(T0 + grace);
        assertTrue(_accepted(1));
        vm.warp(T0 + grace + 1);
        assertFalse(_accepted(1));
        assertTrue(_accepted(2));
    }

    function test_GraceIsCappedAndNeverOutlivesTheRoot() public {
        _add(1, 0);
        uint64 tooLong = registry.MAX_GRACE() + 1;
        vm.expectRevert(IRootRegistryAdminV1.GraceTooLong.selector);
        vm.prank(credentialPublisher);
        registry.publishCredentialRoot(ROOT + 2, 2, T0 + LIFE, tooLong);

        vm.warp(T0 + LIFE - 60);
        _add(2, 1 hours);
        assertEq(registry.credentialRootAcceptedUntil(ROOT + 1), T0 + LIFE);
    }

    /// @dev Roots 1 and 2 both still prove the revoked credential.
    function test_RevocationInvalidatesEveryPreviouslyAcceptedRoot() public {
        _add(1, 0);
        _add(2, 1 hours);
        _add(3, 1 hours);
        assertTrue(_accepted(1) && _accepted(2) && _accepted(3));
        vm.expectEmit(address(registry));
        emit IRootRegistryAdminV1.CredentialRootsRetired(3, REASON);
        _revoke(4);
        for (uint64 v = 1; v <= 3; v++) {
            assertEq(registry.credentialRootAcceptedUntil(ROOT + v), 0);
        }
        assertTrue(_accepted(4));
        // A later additions-only rotation with grace does not bring them back.
        _add(5, 1 hours);
        assertFalse(_accepted(1) || _accepted(2) || _accepted(3));
        assertTrue(_accepted(4) && _accepted(5));
    }

    function test_RetiredRootsCannotBeReactivated() public {
        _add(1, 0);
        _revoke(2);
        uint256 retired = ROOT + 1;
        vm.startPrank(credentialPublisher);
        vm.expectRevert(IRootRegistryAdminV1.RootAlreadyUsed.selector);
        registry.publishCredentialRoot(retired, 3, T0 + LIFE, 0);
        vm.expectRevert(IRootRegistryAdminV1.RootAlreadyUsed.selector);
        registry.publishCredentialRootWithRevocation(retired, 3, T0 + LIFE, REASON);
        vm.stopPrank();
        assertFalse(_accepted(1));
    }

    function test_VersionsIncreaseByExactlyOne() public {
        _add(1, 0);
        uint64[4] memory wrong = [uint64(0), 1, 3, type(uint64).max];
        for (uint256 i = 0; i < wrong.length; i++) {
            vm.expectRevert(
                abi.encodeWithSelector(IRootRegistryAdminV1.WrongVersion.selector, uint64(2))
            );
            vm.prank(credentialPublisher);
            registry.publishCredentialRoot(ROOT + 50, wrong[i], T0 + LIFE, 0);
        }
        vm.expectRevert(
            abi.encodeWithSelector(IRootRegistryAdminV1.WrongVersion.selector, uint64(1))
        );
        vm.prank(policyPublisher);
        registry.publishPolicyRoot(ROOT, 2, T0 + LIFE);
    }

    function test_InvalidRootsAndExpiriesAreRejected() public {
        uint256[3] memory roots = [uint256(0), BN254, type(uint256).max];
        for (uint256 i = 0; i < roots.length; i++) {
            vm.expectRevert(IRootRegistryAdminV1.InvalidRoot.selector);
            vm.prank(credentialPublisher);
            registry.publishCredentialRoot(roots[i], 1, T0 + LIFE, 0);
            vm.expectRevert(IRootRegistryAdminV1.InvalidRoot.selector);
            vm.prank(policyPublisher);
            registry.publishPolicyRoot(roots[i], 1, T0 + LIFE);
        }
        vm.expectRevert(IRootRegistryAdminV1.InvalidExpiry.selector);
        vm.prank(credentialPublisher);
        registry.publishCredentialRoot(ROOT, 1, T0, 0);
        vm.expectRevert(IRootRegistryAdminV1.InvalidExpiry.selector);
        vm.prank(policyPublisher);
        registry.publishPolicyRoot(ROOT, 1, T0);
    }

    function test_EachRoleCanDoOnlyItsOwnJob() public {
        _add(1, 0);
        _policy(1);
        address[4] memory notCredential =
            [policyPublisher, guardian, address(this), makeAddr("stranger")];
        for (uint256 i = 0; i < notCredential.length; i++) {
            vm.startPrank(notCredential[i]);
            vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
            registry.publishCredentialRoot(ROOT + 2, 2, T0 + LIFE, 0);
            vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
            registry.publishCredentialRootWithRevocation(ROOT + 2, 2, T0 + LIFE, REASON);
            vm.stopPrank();
        }
        address[3] memory notPolicy = [credentialPublisher, guardian, address(this)];
        for (uint256 i = 0; i < notPolicy.length; i++) {
            vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
            vm.prank(notPolicy[i]);
            registry.publishPolicyRoot(ROOT + 2, 2, T0 + LIFE);
        }
        vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
        registry.retireCredentialRootsThrough(1, REASON);
        vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
        registry.retirePolicyRoot(1, REASON);
        vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
        vm.prank(policyPublisher);
        registry.retireCredentialRootsThrough(1, REASON);
        vm.expectRevert(IRootRegistryAdminV1.Unauthorized.selector);
        vm.prank(credentialPublisher);
        registry.retirePolicyRoot(1, REASON);
        assertTrue(_accepted(1));
        assertTrue(registry.isPolicyAuthorized(ROOT + 1, 1));
    }

    function test_GuardianEmergencyRetirementIsPermanent() public {
        _add(1, 0);
        _add(2, 1 hours);
        vm.startPrank(guardian);
        vm.expectRevert();
        registry.retireCredentialRootsThrough(3, REASON); // not published yet
        registry.retireCredentialRootsThrough(2, REASON);
        vm.expectRevert(IRootRegistryAdminV1.NothingToRetire.selector);
        registry.retireCredentialRootsThrough(2, REASON);
        vm.stopPrank();
        assertFalse(_accepted(1) || _accepted(2));
        // Recovery needs a new root. The old ones stay retired.
        _add(3, 1 hours);
        assertTrue(_accepted(3));
        assertFalse(_accepted(1) || _accepted(2));
    }

    function test_PolicyRootsHaveNoGrace() public {
        _policy(1);
        assertTrue(registry.isPolicyAuthorized(ROOT + 1, 1));
        assertFalse(registry.isPolicyAuthorized(ROOT + 1, 2), "right root, wrong version");
        assertFalse(registry.isPolicyAuthorized(ROOT + 2, 1), "right version, wrong root");
        _policy(2);
        assertFalse(registry.isPolicyAuthorized(ROOT + 1, 1));
        assertTrue(registry.isPolicyAuthorized(ROOT + 2, 2));

        vm.expectRevert(IRootRegistryAdminV1.RootAlreadyUsed.selector);
        vm.prank(policyPublisher);
        registry.publishPolicyRoot(ROOT + 1, 3, T0 + LIFE);

        vm.warp(T0 + LIFE);
        assertTrue(registry.isPolicyAuthorized(ROOT + 2, 2));
        vm.warp(T0 + LIFE + 1);
        assertFalse(registry.isPolicyAuthorized(ROOT + 2, 2));
    }

    function test_RetiredPolicyIsNotAuthorized() public {
        _policy(1);
        vm.prank(guardian);
        registry.retirePolicyRoot(1, REASON);
        assertFalse(registry.isPolicyAuthorized(ROOT + 1, 1));
        vm.expectRevert(IRootRegistryAdminV1.NothingToRetire.selector);
        vm.prank(guardian);
        registry.retirePolicyRoot(1, REASON);
        _policy(2);
        assertTrue(registry.isPolicyAuthorized(ROOT + 2, 2));
    }

    /// @dev After any sequence of rotations, whatever a revocation retired stays retired.
    function testFuzz_NothingRevokedIsEverAcceptedAgain(uint256 seed) public {
        uint64 revokedThrough;
        for (uint64 v = 1; v <= 12; v++) {
            uint256 roll = uint256(keccak256(abi.encode(seed, v)));
            vm.warp(block.timestamp + (roll >> 8) % 45 minutes);
            if (roll % 4 == 0) {
                _revoke(v);
                revokedThrough = v - 1;
            } else {
                _add(v, uint64((roll >> 64) % (1 hours + 1)));
            }
            for (uint64 old = 1; old <= revokedThrough; old++) {
                assertFalse(_accepted(old));
            }
            assertTrue(_accepted(v));
        }
    }
}
