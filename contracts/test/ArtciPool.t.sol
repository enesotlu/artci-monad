// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test, console2} from "forge-std/Test.sol";
import {ArtciPool} from "../src/ArtciPool.sol";
import {ArtciNaiveBenchmark} from "../src/ArtciNaiveBenchmark.sol";

/// @dev A contract wallet that rejects native-token pushes until told otherwise.
contract RejectingReceiver {
    bool public accept;

    function setAccept(bool a) external {
        accept = a;
    }

    function claim(ArtciPool pool) external {
        pool.claimFallback();
    }

    function claimTo(ArtciPool pool, address payable to) external {
        pool.claimFallbackTo(to);
    }

    receive() external payable {
        require(accept, "push rejected");
    }
}

contract ArtciPoolTest is Test {
    ArtciPool internal pool;

    uint256 internal constant PK1 = 0xA11CE;
    uint256 internal constant PK2 = 0xB0B;
    uint256 internal constant PK3 = 0xC0FFEE;
    uint256 internal constant PK_EVIL = 0xBAD;

    // Real H3 resolution-5 cells (h3-js latLngToCell(lat, lng, 5)).
    uint64 internal constant KAYSERI = 599771591739441151; // 852d115bfffffff — medium (5x)
    uint64 internal constant ANKARA = 599773917464231935; // 852d3333fffffff — medium (5x)
    uint64 internal constant KONYA = 600094599049904127; // 853f6dbbfffffff — low (8x)
    uint64 internal constant ISTANBUL = 599520329710174207; // 851ec903fffffff — high (3x)
    uint64 internal constant HATAY = 599781490565316607; // 852da167fffffff — high (3x)

    uint32 internal constant RECOVERY_DELAY = 1 days;
    uint32 internal constant AFTERSHOCK_WINDOW = 72 hours;
    uint256 internal constant NO_ID_CAP = 1_000_000 ether; // effectively uncapped for unrelated tests
    // KVKK: only keccak256(TCKN ‖ salt) goes on-chain. Demo identities, not real national IDs.
    bytes32 internal constant ID = keccak256("DEMO-TCKN-0001|kyc-salt");
    bytes32 internal constant ID2 = keccak256("DEMO-TCKN-0002|kyc-salt");
    uint256 internal constant T0 = 1_700_000_000;

    address internal o1;
    address internal o2;
    address internal o3;
    address internal evil;
    address internal feeRecipient = makeAddr("feeRecipient");
    address internal lp = makeAddr("lp");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal ngo = makeAddr("ngo");
    address internal family = makeAddr("family");

    function setUp() public {
        vm.warp(T0);
        o1 = vm.addr(PK1);
        o2 = vm.addr(PK2);
        o3 = vm.addr(PK3);
        evil = vm.addr(PK_EVIL);

        pool = _deploy(0);
        vm.deal(lp, 10_000 ether);
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(carol, 100 ether);
        vm.deal(ngo, 100 ether);

        vm.prank(lp);
        pool.depositLiquidity{value: 100 ether}();
    }

    // ───────────────────────────────────────────────────────────── helpers

    function _deploy(uint32 wait) internal returns (ArtciPool) {
        return _deployCapped(wait, NO_ID_CAP);
    }

    function _deployCapped(uint32 wait, uint256 idCap) internal returns (ArtciPool) {
        uint64[] memory cells = new uint64[](3);
        uint8[] memory tiers = new uint8[](3);
        (cells[0], tiers[0]) = (KONYA, 1);
        (cells[1], tiers[1]) = (ISTANBUL, 2);
        (cells[2], tiers[2]) = (HATAY, 2);
        return new ArtciPool([o1, o2, o3], wait, RECOVERY_DELAY, feeRecipient, idCap, AFTERSHOCK_WINDOW, cells, tiers);
    }

    function _sig(uint256 pk, bytes32 structHash) internal pure returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _sigs(uint256 pkA, uint256 pkB, bytes32 h) internal pure returns (bytes[] memory s) {
        s = new bytes[](2);
        s[0] = _sig(pkA, h);
        s[1] = _sig(pkB, h);
    }

    function _one(uint64 c) internal pure returns (uint64[] memory a) {
        a = new uint64[](1);
        a[0] = c;
    }

    function _oneMmi(uint8 m) internal pure returns (uint8[] memory a) {
        a = new uint8[](1);
        a[0] = m;
    }

    function _shakingHash(ArtciPool p, uint64 eid, uint64[] memory cells, uint8[] memory mmis)
        internal
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(block.chainid, address(p), "SHAKING", eid, cells, mmis));
    }

    function _pwaveHash(ArtciPool p, uint64 eid, uint64[] memory cells, uint64 dur) internal view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(p), "PWAVE", eid, cells, dur));
    }

    function _riskHash(ArtciPool p, uint64[] memory cells, uint8[] memory tiers, uint64 nonce)
        internal
        view
        returns (bytes32)
    {
        return keccak256(abi.encode(block.chainid, address(p), "RISK", cells, tiers, nonce));
    }

    function _report(ArtciPool p, uint64 eid, uint64 cell, uint8 mmi) internal {
        uint64[] memory cells = _one(cell);
        uint8[] memory mmis = _oneMmi(mmi);
        p.reportShaking(eid, cells, mmis, _sigs(PK1, PK2, _shakingHash(p, eid, cells, mmis)));
    }

    function _freeze(ArtciPool p, uint64 eid, uint64 cell, uint64 dur) internal {
        uint64[] memory cells = _one(cell);
        p.reportPWaveFreeze(eid, cells, dur, _sigs(PK2, PK3, _pwaveHash(p, eid, cells, dur)));
    }

    function _buy(address who, uint64 cell, uint256 value) internal returns (uint256 idx) {
        vm.prank(who);
        idx = pool.buyPolicy{value: value}(cell, ID);
    }

    function _status(ArtciPool p, uint64 cell, uint256 idx) internal view returns (uint8 status) {
        (,,, status,,,) = p.cellPolicies(cell, idx);
    }

    function _exposure(ArtciPool p, uint64 cell) internal view returns (uint88 exposure) {
        (,,, exposure,,) = p.cellStates(cell);
    }

    function _freezeUntil(ArtciPool p, uint64 cell) internal view returns (uint64 until) {
        (until,,,,,) = p.cellStates(cell);
    }

    function _nextIndex(ArtciPool p, uint64 cell) internal view returns (uint32 idx) {
        (,, idx,,,) = p.cellStates(cell);
    }

    // ───────────────────────────────────────────────────────────── 1. liquidity

    function test_DepositLiquidity_UpdatesBalance() public {
        assertEq(pool.lpBalances(lp), 100 ether);
        assertEq(pool.totalLiquidity(), 100 ether);
        assertEq(address(pool).balance, 100 ether);

        vm.prank(bob);
        pool.depositLiquidity{value: 2 ether}();
        assertEq(pool.lpBalances(bob), 2 ether);
        assertEq(pool.totalLiquidity(), 102 ether);

        vm.prank(bob);
        vm.expectRevert(ArtciPool.LiquidityTooLow.selector);
        pool.depositLiquidity{value: 0.0009 ether}();
    }

    // ───────────────────────────────────────────────────────────── 2. packed storage

    function test_BuyPolicy_StoresPackedInCellArray() public {
        vm.expectEmit(true, true, true, true, address(pool));
        emit ArtciPool.PolicyPurchased(KAYSERI, alice, ID, 0, 0.05 ether, 5, address(0));
        uint256 idx = _buy(alice, KAYSERI, 0.01 ether);
        _buy(bob, KAYSERI, 0.02 ether);
        assertEq(idx, 0);

        (address holder, uint96 payout, uint32 createdAt, uint8 status, uint8 flags, address sponsor, bytes32 idh) =
            pool.cellPolicies(KAYSERI, 0);
        assertEq(holder, alice);
        assertEq(payout, 0.05 ether);
        assertEq(createdAt, T0);
        assertEq(status, uint8(ArtciPool.PolicyStatus.Active));
        assertEq(flags, 0);
        assertEq(sponsor, address(0), "self-bought: no sponsor");
        assertEq(idh, ID);

        // Raw storage proof: cellPolicies is storage slot 0; Policy = exactly 3 packed slots
        // (holder|payout, createdAt|status|flags|sponsor, identityHash), consecutive policies of a
        // cell are contiguous (MIP-8 page friendly).
        bytes32 data = keccak256(abi.encode(keccak256(abi.encode(KAYSERI, uint256(0)))));
        assertEq(uint256(vm.load(address(pool), data)), uint256(uint160(alice)) | (uint256(0.05 ether) << 160));
        assertEq(uint256(vm.load(address(pool), bytes32(uint256(data) + 1))), T0);
        assertEq(vm.load(address(pool), bytes32(uint256(data) + 2)), ID);
        assertEq(
            uint256(vm.load(address(pool), bytes32(uint256(data) + 3))),
            uint256(uint160(bob)) | (uint256(0.1 ether) << 160)
        );

        // CellState = one slot (slot 2 mapping):
        // freezeUntil | policyCount<<64 | next<<96 | exposure<<128 | tier<<216 | aftershockUntil<<224
        bytes32 cellSlot = keccak256(abi.encode(KAYSERI, uint256(2)));
        assertEq(uint256(vm.load(address(pool), cellSlot)), (uint256(2) << 64) | (uint256(0.15 ether) << 128));
        assertEq(pool.getCellPoliciesCount(KAYSERI), 2);
    }

    // ───────────────────────────────────────────────────────────── 3. sponsored onboarding

    function test_BuyPolicyFor_SponsoredByNGOOrApp() public {
        vm.prank(ngo);
        uint256 idx = pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, alice, family, ID);

        (address holder, uint96 payout,,, uint8 flags, address sponsor, bytes32 idh) = pool.cellPolicies(KAYSERI, idx);
        assertEq(holder, alice, "citizen is the beneficiary, not the NGO");
        assertEq(payout, 0.05 ether);
        assertEq(flags, 1, "recovery flag set");
        assertEq(pool.policyRecovery(KAYSERI, idx), family);
        assertEq(sponsor, ngo, "sponsor recorded for the audit trail");
        assertEq(idh, ID);

        (uint128 fees, uint128 lpPremium) = pool.cellPremiums(KAYSERI);
        assertEq(fees, 0, "sponsored purchase pays 0% protocol fee");
        assertEq(lpPremium, 0.01 ether);

        vm.prank(ngo);
        vm.expectRevert(ArtciPool.ZeroBeneficiary.selector);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, address(0), family, ID);
    }

    // ───────────────────────────────────────────────────────────── 4–5. purchase reverts

    function test_RevertBuyPolicy_WhenZeroValue() public {
        vm.prank(alice);
        vm.expectRevert(ArtciPool.ZeroValue.selector);
        pool.buyPolicy{value: 0}(KAYSERI, ID);
    }

    function test_RevertBuyPolicy_WhenPoolBalanceInsufficient() public {
        ArtciPool empty = _deploy(0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.InsufficientPoolBalance.selector, 1 ether, 5 ether));
        empty.buyPolicy{value: 1 ether}(KAYSERI, ID);
    }

    // ───────────────────────────────────────────────────────────── 6–8. seismic front-run lock

    function test_PWaveFreeze_LocksCellInSameBlock() public {
        uint64[] memory cells = _one(KAYSERI);
        vm.expectEmit(true, false, false, true, address(pool));
        emit ArtciPool.PWaveFrozen(1, cells, uint64(T0 + 60));
        _freeze(pool, 1, KAYSERI, 60);

        assertEq(_freezeUntil(pool, KAYSERI), T0 + 60);
        assertTrue(pool.processedPWaveEvents(1));

        // Unaffected cell keeps trading in the same block (per-cell isolation).
        _buy(bob, ANKARA, 0.01 ether);
        assertEq(pool.getCellPoliciesCount(ANKARA), 1);

        // The same P-wave signatures cannot be replayed to re-freeze later.
        vm.expectRevert(ArtciPool.EventAlreadyProcessed.selector);
        _freeze(pool, 1, KAYSERI, 60);
    }

    function test_RevertBuyPolicy_WhenCellFrozenByPWave() public {
        _buy(alice, KAYSERI, 0.01 ether); // honest buyer, before the quake
        _freeze(pool, 7, KAYSERI, 60); // P-wave detected

        // Attacker sees the early warning and tries to buy before the S-wave: same block → REVERT.
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.CellFrozen.selector, uint64(T0 + 60)));
        pool.buyPolicy{value: 0.01 ether}(KAYSERI, ID);

        vm.prank(ngo);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.CellFrozen.selector, uint64(T0 + 60)));
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, bob, address(0), ID);

        assertEq(pool.getCellPoliciesCount(KAYSERI), 1);
    }

    function test_AllowBuyPolicy_AfterPWaveFreezeExpires() public {
        _freeze(pool, 1, KAYSERI, 60);
        vm.warp(T0 + 59);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.CellFrozen.selector, uint64(T0 + 60)));
        pool.buyPolicy{value: 0.01 ether}(KAYSERI, ID);

        vm.warp(T0 + 60);
        _buy(alice, KAYSERI, 0.01 ether);
        assertEq(pool.getCellPoliciesCount(KAYSERI), 1);
    }

    // ───────────────────────────────────────────────────────────── 9–12. oracle quorum

    function test_RevertReportShaking_WithSingleSignature() public {
        uint64[] memory cells = _one(KAYSERI);
        uint8[] memory mmis = _oneMmi(8);
        bytes[] memory sigs = new bytes[](1);
        sigs[0] = _sig(PK1, _shakingHash(pool, 1, cells, mmis));
        vm.expectRevert(ArtciPool.InsufficientSignatures.selector);
        pool.reportShaking(1, cells, mmis, sigs);
    }

    function test_RevertReportShaking_WithDuplicateOracleSigner() public {
        uint64[] memory cells = _one(KAYSERI);
        uint8[] memory mmis = _oneMmi(8);
        bytes[] memory sigs = _sigs(PK1, PK1, _shakingHash(pool, 1, cells, mmis));
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.DuplicateSigner.selector, o1));
        pool.reportShaking(1, cells, mmis, sigs);
    }

    function test_RevertReportShaking_WithUnauthorizedSigner() public {
        uint64[] memory cells = _one(KAYSERI);
        uint8[] memory mmis = _oneMmi(8);
        bytes[] memory sigs = _sigs(PK1, PK_EVIL, _shakingHash(pool, 1, cells, mmis));
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.UnauthorizedSigner.selector, evil));
        pool.reportShaking(1, cells, mmis, sigs);

        // A tampered MMI invalidates genuine signatures.
        bytes[] memory good = _sigs(PK1, PK2, _shakingHash(pool, 1, cells, mmis));
        uint8[] memory tampered = _oneMmi(12);
        vm.expectPartialRevert(ArtciPool.UnauthorizedSigner.selector);
        pool.reportShaking(1, cells, tampered, good);
    }

    function test_RevertReportShaking_ReplaySameEventId() public {
        uint64[] memory cells = _one(KAYSERI);
        uint8[] memory mmis = _oneMmi(7);
        bytes[] memory sigs = _sigs(PK1, PK3, _shakingHash(pool, 42, cells, mmis));
        pool.reportShaking(42, cells, mmis, sigs);
        assertTrue(pool.processedEvents(42));
        assertEq(pool.eventTimestamps(42), T0);
        assertEq(pool.eventCellMmi(42, KAYSERI), 7);

        vm.expectRevert(ArtciPool.EventAlreadyProcessed.selector);
        pool.reportShaking(42, cells, mmis, sigs);

        // Cross-contract / cross-chain replay is bound out by (chainid, address(this)) in the digest.
        ArtciPool other = _deploy(0);
        vm.expectPartialRevert(ArtciPool.UnauthorizedSigner.selector);
        other.reportShaking(42, cells, mmis, sigs);
    }

    // ───────────────────────────────────────────────────────────── 13–18. settlement

    function test_SettleBatch_FullPayout_WhenMMI7Plus() public {
        _buy(alice, KAYSERI, 0.01 ether);
        _report(pool, 1, KAYSERI, 7);

        uint256 before = alice.balance;
        uint256 settled = pool.settleCellBatch(1, KAYSERI, 100);
        assertEq(settled, 1);
        assertEq(alice.balance - before, 0.05 ether, "100% at MMI VII");
        assertEq(_status(pool, KAYSERI, 0), uint8(ArtciPool.PolicyStatus.Paid));
        assertEq(_exposure(pool, KAYSERI), 0);
    }

    function test_SettleBatch_HalfPayout_WhenMMI6() public {
        _buy(alice, KAYSERI, 0.01 ether);
        _report(pool, 1, KAYSERI, 6);

        uint256 before = alice.balance;
        pool.settleCellBatch(1, KAYSERI, 100);
        assertEq(alice.balance - before, 0.025 ether, "50% at MMI VI");
        assertEq(_status(pool, KAYSERI, 0), uint8(ArtciPool.PolicyStatus.Paid));
    }

    function test_RevertSettleBatch_WhenMMIBelow6() public {
        _buy(alice, KAYSERI, 0.01 ether);
        _report(pool, 1, KAYSERI, 5);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.MmiBelowThreshold.selector, uint8(5)));
        pool.settleCellBatch(1, KAYSERI, 100);

        // Cell not in the report → MMI 0.
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.MmiBelowThreshold.selector, uint8(0)));
        pool.settleCellBatch(1, ANKARA, 100);

        // Unknown event.
        vm.expectRevert(ArtciPool.EventNotProcessed.selector);
        pool.settleCellBatch(99, KAYSERI, 100);
    }

    function test_SkipPolicy_BoughtInsideWaitingPeriod() public {
        ArtciPool p = _deploy(3600);
        assertEq(p.waitingPeriod(), 3600);
        vm.prank(lp);
        p.depositLiquidity{value: 10 ether}();

        vm.prank(alice);
        p.buyPolicy{value: 0.01 ether}(KAYSERI, ID); // T0
        vm.warp(T0 + 4000);
        vm.prank(bob);
        p.buyPolicy{value: 0.01 ether}(KAYSERI, ID); // T0+4000
        vm.warp(T0 + 5000); // quake: alice covered (5000 ≥ 3600), bob still waiting (4000+3600 > 5000)
        _report(p, 1, KAYSERI, 9);

        uint256 a0 = alice.balance;
        uint256 b0 = bob.balance;
        uint256 settled = p.settleCellBatch(1, KAYSERI, 10);
        assertEq(settled, 1);
        assertEq(alice.balance - a0, 0.05 ether);
        assertEq(bob.balance, b0, "bought inside waiting period: not paid");
        assertEq(_status(p, KAYSERI, 1), uint8(ArtciPool.PolicyStatus.Active));
        assertEq(_nextIndex(p, KAYSERI), 2);
        assertEq(_exposure(p, KAYSERI), 0);
    }

    function test_ProRataScaling_WhenPoolUnderfunded() public {
        ArtciPool p = _deploy(0);
        vm.prank(lp);
        p.depositLiquidity{value: 1 ether}();
        address[3] memory buyers = [alice, bob, carol];
        for (uint256 i; i < 3; ++i) {
            vm.prank(buyers[i]);
            p.buyPolicy{value: 0.05 ether}(KAYSERI, ID); // each 0.25 ether cover, 0.75 ether total
        }
        // The solvency guard keeps cover ≤ 85% of the balance at purchase time, so a shortfall can
        // only appear afterwards (defense in depth). Simulate one: the balance drops to 0.6 ether.
        vm.deal(address(p), 0.6 ether);
        _report(p, 1, KAYSERI, 8);

        uint256[3] memory before = [alice.balance, bob.balance, carol.balance];
        p.settleCellBatch(1, KAYSERI, 10);

        uint256 expected = uint256(0.25 ether) * 0.6 ether / 0.75 ether; // 0.2 ether each
        assertEq(alice.balance - before[0], expected);
        assertEq(bob.balance - before[1], expected);
        assertEq(carol.balance - before[2], expected);
        assertLt(address(p).balance, 3, "only rounding dust left, never over-paid");
    }

    function test_SettleInMultipleBatches_AdvancesNextIndex() public {
        address[5] memory who = [alice, bob, carol, ngo, family];
        vm.deal(family, 1 ether);
        for (uint256 i; i < 5; ++i) {
            _buy(who[i], KAYSERI, 0.01 ether);
        }
        _report(pool, 1, KAYSERI, 7);

        assertEq(pool.settleCellBatch(1, KAYSERI, 2), 2);
        assertEq(_nextIndex(pool, KAYSERI), 2);
        assertEq(_status(pool, KAYSERI, 1), uint8(ArtciPool.PolicyStatus.Paid));
        assertEq(_status(pool, KAYSERI, 2), uint8(ArtciPool.PolicyStatus.Active));

        assertEq(pool.settleCellBatch(1, KAYSERI, 2), 2);
        assertEq(_nextIndex(pool, KAYSERI), 4);

        assertEq(pool.settleCellBatch(1, KAYSERI, 100), 1);
        assertEq(_nextIndex(pool, KAYSERI), 5);
        assertEq(_exposure(pool, KAYSERI), 0);

        assertEq(pool.settleCellBatch(1, KAYSERI, 100), 0, "nothing left");
    }

    // ───────────────────────────────────────────────────────────── 19–22. push / pull / family recovery

    function test_PullFallback_WhenReceiverRejectsPush() public {
        RejectingReceiver wallet = new RejectingReceiver();
        vm.prank(ngo);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, address(wallet), address(0), ID);
        _report(pool, 1, KAYSERI, 7);
        pool.settleCellBatch(1, KAYSERI, 10);

        assertEq(_status(pool, KAYSERI, 0), uint8(ArtciPool.PolicyStatus.FallbackPending));
        (uint128 amount, uint64 unlockAt, address recovery,,,,,) = pool.fallbackClaims(address(wallet));
        assertEq(amount, 0.05 ether);
        assertEq(unlockAt, T0 + RECOVERY_DELAY);
        assertEq(recovery, address(0));
        assertEq(pool.totalFallbackOwed(), 0.05 ether);

        // Still rejecting → claim reverts and nothing is lost.
        vm.expectRevert(ArtciPool.TransferFailed.selector);
        wallet.claim(pool);

        wallet.setAccept(true);
        wallet.claim(pool);
        assertEq(address(wallet).balance, 0.05 ether);
        assertEq(pool.totalFallbackOwed(), 0);
    }

    function test_ClaimByRecovery_AfterDelay() public {
        vm.prank(ngo);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, alice, family, ID); // family in another city
        _report(pool, 1, KAYSERI, 8);
        pool.settleCellBatch(1, KAYSERI, 10);

        // Policies with a recovery address are booked to the pull ledger, guarded by the delay.
        assertEq(_status(pool, KAYSERI, 0), uint8(ArtciPool.PolicyStatus.FallbackPending));
        (uint128 amount,, address recovery,,,,,) = pool.fallbackClaims(alice);
        assertEq(amount, 0.05 ether);
        assertEq(recovery, family);

        vm.warp(T0 + RECOVERY_DELAY); // phone lost under rubble — family steps in
        uint256 f0 = family.balance;
        vm.prank(family);
        pool.claimByRecovery(alice);
        assertEq(family.balance - f0, 0.05 ether);
        (amount,,,,,,,) = pool.fallbackClaims(alice);
        assertEq(amount, 0);
        assertEq(pool.totalFallbackOwed(), 0);
    }

    function test_RevertClaimByRecovery_BeforeDelayOrWrongCaller() public {
        vm.prank(ngo);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, alice, family, ID);
        _report(pool, 1, KAYSERI, 8);
        pool.settleCellBatch(1, KAYSERI, 10);

        vm.prank(family);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.RecoveryLocked.selector, uint64(T0 + RECOVERY_DELAY)));
        pool.claimByRecovery(alice);

        vm.warp(T0 + RECOVERY_DELAY);
        vm.prank(bob);
        vm.expectRevert(ArtciPool.NotRecoveryAddress.selector);
        pool.claimByRecovery(alice);

        vm.prank(family);
        vm.expectRevert(ArtciPool.NothingToClaim.selector);
        pool.claimByRecovery(bob);
    }

    function test_RevertDoubleClaim_Fallback() public {
        vm.prank(ngo);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, alice, family, ID);
        _report(pool, 1, KAYSERI, 7);
        pool.settleCellBatch(1, KAYSERI, 10);

        uint256 a0 = alice.balance;
        vm.prank(alice); // beneficiary can claim immediately
        pool.claimFallback();
        assertEq(alice.balance - a0, 0.05 ether);

        vm.prank(alice);
        vm.expectRevert(ArtciPool.NothingToClaim.selector);
        pool.claimFallback();

        vm.warp(T0 + RECOVERY_DELAY);
        vm.prank(family);
        vm.expectRevert(ArtciPool.NothingToClaim.selector);
        pool.claimByRecovery(alice);

        // Settling again cannot pay twice.
        assertEq(pool.settleCellBatch(1, KAYSERI, 10), 0);
    }

    // ───────────────────────────────────────────────────────────── 23. ownerless

    function test_Ownerless_NoAdminFunctionsInContract() public {
        string[14] memory sigs = [
            "owner()",
            "admin()",
            "pause()",
            "unpause()",
            "adminWithdraw(uint256)",
            "sweep(address)",
            "withdraw(uint256)",
            "withdrawLiquidity(uint256)",
            "emergencyWithdraw()",
            "upgradeTo(address)",
            "upgradeToAndCall(address,bytes)",
            "transferOwnership(address)",
            "renounceOwnership()",
            "setOracles(address,address,address)"
        ];
        uint256 balBefore = address(pool).balance;
        for (uint256 i; i < sigs.length; ++i) {
            address[3] memory callers = [lp, feeRecipient, o1];
            for (uint256 j; j < 3; ++j) {
                vm.prank(callers[j]);
                (bool ok,) =
                    address(pool).call(abi.encodeWithSignature(sigs[i], address(this), address(this), address(this)));
                assertFalse(ok, sigs[i]);
            }
        }
        // No receive()/fallback(): value can enter only via depositLiquidity / buyPolicy.
        vm.prank(lp);
        (bool sent,) = address(pool).call{value: 1 ether}("");
        assertFalse(sent);

        // An oracle cannot drain funds alone either: claims with nothing owed revert.
        vm.prank(o1);
        vm.expectRevert(ArtciPool.NothingToClaim.selector);
        pool.claimFallback();

        assertEq(address(pool).balance, balBefore);
        address[3] memory oracles = pool.getOracles();
        assertEq(oracles[0], o1);
        assertEq(oracles[1], o2);
        assertEq(oracles[2], o3);
    }

    // ───────────────────────────────────────────────────────────── 24–25. gas

    /// @dev v1 fit 1000 policies per tx (21.7M). v2 adds per-policy compliance work (identity
    ///      ledger + PayoutAuditReceipt) → ~31.2k gas/policy (EVM schedule, isolated tx), so one
    ///      30M tx settles ~960 policies; bigger cells settle in further permissionless batches.
    function test_BatchSettle_900Policies_Within30MGasLimit() public {
        uint256 n = 900;
        address[] memory holders = new address[](n);
        for (uint256 i; i < n; ++i) {
            holders[i] = address(uint160(0x10000000 + i));
            vm.deal(holders[i], 1 ether);
            vm.prank(holders[i]);
            pool.buyPolicy{value: 0.01 ether}(KAYSERI, keccak256(abi.encode("DEMO-TCKN", i))); // distinct identities
        }
        _report(pool, 1, KAYSERI, 7);

        // Make storage and recipient accounts cold so the measurement is a fresh-transaction cost.
        vm.cool(address(pool));
        for (uint256 i; i < n; ++i) {
            vm.cool(holders[i]);
        }
        uint256 g0 = gasleft();
        uint256 settled = pool.settleCellBatch(1, KAYSERI, n);
        uint256 gasUsed = g0 - gasleft();

        console2.log("settleCellBatch(900 policies) gas (EVM schedule, excl. 21k intrinsic):", gasUsed);
        console2.log("gas per policy:", gasUsed / n);
        assertEq(settled, n);
        assertLt(gasUsed, 30_000_000, "900-policy batch must fit Monad's 30M per-tx gas limit");
        assertEq(holders[n - 1].balance, 1 ether - 0.01 ether + 0.05 ether);
    }

    function test_GasBenchmark_MIP8Packed_Vs_NaiveMapping() public {
        uint256 n = 100;
        ArtciNaiveBenchmark naive = new ArtciNaiveBenchmark();
        vm.prank(lp);
        naive.depositLiquidity{value: 100 ether}();

        (uint256 packedBuy, uint256 naiveBuy, address[] memory holders) = _benchBuys(naive, n);
        _report(pool, 1, KAYSERI, 7);
        (uint256 packedSettle, uint256 naiveSettle) = _benchSettles(naive, holders);

        console2.log("=== 100 policies: ArtciPool (packed Policy[]) vs ArtciNaiveBenchmark (scattered mapping) ===");
        console2.log("avg buyPolicy gas, packed:", packedBuy / n);
        console2.log("avg buyPolicy gas, naive :", naiveBuy / n);
        console2.log("settle(100) gas,  packed:", packedSettle);
        console2.log("settle(100) gas,  naive :", naiveSettle);
        console2.log("buy savings (bps):", (naiveBuy - packedBuy) * 10_000 / naiveBuy);
        // v2 settle does per-policy compliance work the naive contract does not do: it releases the
        // identity's Sybil-cap exposure, adds to its audited total and emits PayoutAuditReceipt.
        // So settle is no longer like-for-like; report the compliance overhead instead of a saving.
        if (packedSettle > naiveSettle) {
            console2.log(
                "settle compliance overhead vs naive (bps):", (packedSettle - naiveSettle) * 10_000 / naiveSettle
            );
        } else {
            console2.log("settle savings (bps):", (naiveSettle - packedSettle) * 10_000 / naiveSettle);
        }

        assertLt(packedBuy, naiveBuy, "packed purchase (with identity + solvency checks) stays cheaper");
        assertLt(packedSettle / n, 33_000, "settle incl. compliance < 33k gas per policy (>= 900 per 30M tx)");
        assertEq(pool.getCellPoliciesCount(KAYSERI), naive.getCellPoliciesCount(KAYSERI));
    }

    function _benchBuys(ArtciNaiveBenchmark naive, uint256 n)
        internal
        returns (uint256 packedBuy, uint256 naiveBuy, address[] memory holders)
    {
        holders = new address[](n);
        for (uint256 i; i < n; ++i) {
            address h = address(uint160(0x20000000 + i));
            holders[i] = h;
            vm.deal(h, 1 ether);

            vm.cool(address(pool));
            vm.prank(h);
            uint256 g0 = gasleft();
            pool.buyPolicy{value: 0.01 ether}(KAYSERI, keccak256(abi.encode("DEMO-TCKN", i))); // fresh identity slot
            packedBuy += g0 - gasleft();

            vm.cool(address(naive));
            vm.prank(h);
            g0 = gasleft();
            naive.buyPolicy{value: 0.01 ether}(KAYSERI);
            naiveBuy += g0 - gasleft();
        }
    }

    function _benchSettles(ArtciNaiveBenchmark naive, address[] memory holders)
        internal
        returns (uint256 packedSettle, uint256 naiveSettle)
    {
        uint256 n = holders.length;
        vm.cool(address(pool));
        for (uint256 i; i < n; ++i) {
            vm.cool(holders[i]);
        }
        uint256 g0 = gasleft();
        pool.settleCellBatch(1, KAYSERI, n);
        packedSettle = g0 - gasleft();

        vm.cool(address(naive));
        for (uint256 i; i < n; ++i) {
            vm.cool(holders[i]);
        }
        g0 = gasleft();
        naive.settleCellBatch(KAYSERI, 7, n);
        naiveSettle = g0 - gasleft();
    }

    // ───────────────────────────────────────────────────────────── 26. risk tiers

    function test_RiskBasedPricing_AppliesTierMultiplier() public {
        assertEq(pool.multiplierForTier(0), 5);
        assertEq(pool.multiplierForTier(1), 8);
        assertEq(pool.multiplierForTier(2), 3);

        _buy(alice, KONYA, 0.01 ether);
        _buy(alice, KAYSERI, 0.01 ether);
        _buy(alice, ISTANBUL, 0.01 ether);
        (, uint96 low,,,,,) = pool.cellPolicies(KONYA, 0);
        (, uint96 med,,,,,) = pool.cellPolicies(KAYSERI, 0);
        (, uint96 high,,,,,) = pool.cellPolicies(ISTANBUL, 0);
        assertEq(low, 0.08 ether, "low risk 8x");
        assertEq(med, 0.05 ether, "medium risk 5x");
        assertEq(high, 0.03 ether, "high risk / fault line 3x");

        // Ownerless update: 2-of-3 oracle quorum re-classifies Kayseri as high risk.
        uint64[] memory cells = _one(KAYSERI);
        uint8[] memory tiers = _oneMmi(2);
        bytes[] memory s = _sigs(PK2, PK3, _riskHash(pool, cells, tiers, 1));

        bytes[] memory single = new bytes[](1);
        single[0] = s[0];
        vm.expectRevert(ArtciPool.InsufficientSignatures.selector);
        pool.setCellRiskTiers(cells, tiers, 1, single);

        pool.setCellRiskTiers(cells, tiers, 1, s);
        (,,,, uint8 tier,) = pool.cellStates(KAYSERI);
        assertEq(tier, 2);

        vm.expectRevert(ArtciPool.NonceUsed.selector);
        pool.setCellRiskTiers(cells, tiers, 1, s);

        uint8[] memory bad = _oneMmi(3);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.InvalidTier.selector, uint8(3)));
        pool.setCellRiskTiers(cells, bad, 2, _sigs(PK1, PK2, _riskHash(pool, cells, bad, 2)));

        _buy(bob, KAYSERI, 0.01 ether);
        (, uint96 newCover,,,,,) = pool.cellPolicies(KAYSERI, 1);
        assertEq(newCover, 0.03 ether, "new policies priced at the new tier");
        (, uint96 oldCover,,,,,) = pool.cellPolicies(KAYSERI, 0);
        assertEq(oldCover, 0.05 ether, "existing cover is never changed retroactively");
    }

    // ───────────────────────────────────────────────────────────── 27. protocol revenue

    function test_ProtocolFee_2Percent_And_LPYield98Percent() public {
        _buy(alice, KAYSERI, 1 ether);
        (uint128 fees, uint128 lpPremium) = pool.cellPremiums(KAYSERI);
        assertEq(fees, 0.02 ether, "2% protocol fee");
        assertEq(lpPremium, 0.98 ether, "98% stays in the pool as LP premium yield");
        (uint256 pf, uint256 py) = pool.getPendingPremiums(_one(KAYSERI));
        assertEq(pf, 0.02 ether);
        assertEq(py, 0.98 ether);

        // Anyone may trigger the sweep; funds can only go to the immutable fee recipient.
        uint256 r0 = feeRecipient.balance;
        vm.prank(bob);
        uint256 claimed = pool.claimProtocolFees(_one(KAYSERI));
        assertEq(claimed, 0.02 ether);
        assertEq(feeRecipient.balance - r0, 0.02 ether);
        assertEq(pool.totalProtocolFees(), 0.02 ether);
        assertEq(pool.totalPremiumYieldForLPs(), 0.98 ether);
        assertEq(address(pool).balance, 100 ether + 0.98 ether);

        // No double sweep.
        vm.prank(feeRecipient);
        assertEq(pool.claimProtocolFees(_one(KAYSERI)), 0);
        assertEq(feeRecipient.balance - r0, 0.02 ether);

        // The fee recipient has no path into the main pool.
        vm.startPrank(feeRecipient);
        (bool ok1,) = address(pool).call(abi.encodeWithSignature("adminWithdraw(uint256)", 1 ether));
        (bool ok2,) = address(pool).call(abi.encodeWithSignature("withdraw(uint256)", 1 ether));
        (bool ok3,) = address(pool).call(abi.encodeWithSignature("sweep(address)", feeRecipient));
        vm.stopPrank();
        assertFalse(ok1 || ok2 || ok3);
        assertEq(address(pool).balance, 100.98 ether);

        (uint256 bal, uint256 liq, uint256 totFees, uint256 totYield, uint256 owed) = pool.getPoolStats();
        assertEq(bal, 100.98 ether);
        assertEq(liq, 100 ether);
        assertEq(totFees, 0.02 ether);
        assertEq(totYield, 0.98 ether);
        assertEq(owed, 0);
    }

    // ───────────────────────────────────────────────────────────── extra hardening

    function test_SettleNeverTouchesPoliciesBoughtAfterEvent() public {
        _buy(alice, KAYSERI, 0.01 ether);
        _report(pool, 1, KAYSERI, 7);
        vm.warp(T0 + pool.SHAKING_FREEZE()); // post-quake freeze ends
        _buy(bob, KAYSERI, 0.01 ether); // bought after the event

        assertEq(pool.settleCellBatch(1, KAYSERI, 10), 1);
        assertEq(_nextIndex(pool, KAYSERI), 1, "cursor stops before post-event policy");
        assertEq(_status(pool, KAYSERI, 1), uint8(ArtciPool.PolicyStatus.Active));
        // Bought inside the Omori window → 2x cover (0.02 ether), still live for the next event.
        assertEq(_exposure(pool, KAYSERI), 0.02 ether, "bob's cover still live for the next event");
    }

    function test_ReportShaking_FreezesCellsAfterQuake() public {
        _report(pool, 1, KAYSERI, 7);
        assertEq(_freezeUntil(pool, KAYSERI), T0 + pool.SHAKING_FREEZE());
        vm.prank(bob);
        vm.expectPartialRevert(ArtciPool.CellFrozen.selector);
        pool.buyPolicy{value: 0.01 ether}(KAYSERI, ID);
    }

    function testFuzz_BuyPolicy_CoverMatchesTier(uint96 value, uint8 tierSeed) public {
        value = uint96(bound(value, 1, 1 ether));
        uint64 cell = [KAYSERI, KONYA, ISTANBUL][tierSeed % 3];
        uint256 mult = [uint256(5), 8, 3][tierSeed % 3];
        vm.deal(alice, 2 ether);
        uint256 idx = _buy(alice, cell, value);
        (, uint96 cover,,,,,) = pool.cellPolicies(cell, idx);
        assertEq(cover, uint256(value) * mult);
        (uint128 fees, uint128 lpPremium) = pool.cellPremiums(cell);
        assertEq(uint256(fees) + lpPremium, value);
        assertEq(fees, uint256(value) * 200 / 10_000);
    }

    // ───────────────────────────────────────────────────────────── v2: compliance & automatic safety

    function _ledger(ArtciPool p, bytes32 idh) internal view returns (uint128 exposure, uint128 paid) {
        (exposure, paid) = p.identityLedger(idh);
    }

    function test_Compliance_AuditReceiptAndIdentityHash() public {
        // NGO sponsors a citizen: only keccak256(TCKN ‖ salt) is stored, never the raw ID.
        vm.prank(ngo);
        uint256 idx = pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, alice, address(0), ID);
        (,,,,, address sponsor, bytes32 idh) = pool.cellPolicies(KAYSERI, idx);
        assertEq(sponsor, ngo);
        assertEq(idh, ID);
        (uint128 exp0,) = _ledger(pool, ID);
        assertEq(exp0, 0.05 ether, "identity exposure booked at purchase");

        _report(pool, 1, KAYSERI, 7);
        vm.expectEmit(true, true, true, true, address(pool));
        emit ArtciPool.PayoutAuditReceipt(1, KAYSERI, alice, ID, ngo, 7, 0.05 ether, uint64(T0));
        pool.settleCellBatch(1, KAYSERI, 10);

        (uint256 receipts, uint256 totalPaid, uint256 entries) = pool.getAuditSummary();
        assertEq(receipts, 1);
        assertEq(totalPaid, 0.05 ether);
        assertEq(entries, 1);
        ArtciPool.AuditEntry[] memory log_ = pool.getAuditIndex(0, 10);
        assertEq(log_.length, 1);
        assertEq(log_[0].eventId, 1);
        assertEq(log_[0].h3Cell, KAYSERI);
        assertEq(log_[0].blockNumber, block.number, "index points to the block holding the receipt logs");
        assertEq(log_[0].receipts, 1);
        assertEq(log_[0].kind, 0);

        (uint128 exp1, uint128 paid1) = _ledger(pool, ID);
        assertEq(exp1, 0, "cover released after payout");
        assertEq(paid1, 0.05 ether, "lifetime audited amount per identity");
        assertEq(pool.identityExposure(ID), 0);
    }

    function test_Compliance_ReceiptOnFallbackAndRecoveryClaims() public {
        // Pull path 1: a contract wallet rejects the push, then claims → receipt (kind 1).
        RejectingReceiver wallet = new RejectingReceiver();
        vm.prank(ngo);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, address(wallet), address(0), ID);
        // Pull path 2: a policy with a family recovery address → claimByRecovery → receipt (kind 2).
        vm.prank(ngo);
        pool.buyPolicyFor{value: 0.01 ether}(KAYSERI, bob, family, ID2);
        _report(pool, 7, KAYSERI, 6); // MMI VI → 50%
        pool.settleCellBatch(7, KAYSERI, 10);
        (uint256 receipts,,) = pool.getAuditSummary();
        assertEq(receipts, 0, "nothing paid yet: no receipt before money moves");

        wallet.setAccept(true);
        vm.expectEmit(true, true, true, true, address(pool));
        emit ArtciPool.PayoutAuditReceipt(7, KAYSERI, address(wallet), ID, ngo, 6, 0.025 ether, uint64(T0));
        wallet.claim(pool);

        vm.warp(T0 + RECOVERY_DELAY);
        vm.expectEmit(true, true, true, true, address(pool));
        emit ArtciPool.PayoutAuditReceipt(7, KAYSERI, bob, ID2, ngo, 6, 0.025 ether, uint64(T0 + RECOVERY_DELAY));
        vm.prank(family);
        pool.claimByRecovery(bob);

        (uint256 r, uint256 total, uint256 entries) = pool.getAuditSummary();
        assertEq(r, 2);
        assertEq(total, 0.05 ether);
        assertEq(entries, 2);
        ArtciPool.AuditEntry[] memory log_ = pool.getAuditIndex(0, 10);
        assertEq(log_[0].kind, 1);
        assertEq(log_[1].kind, 2);
        (, uint128 paidBob) = _ledger(pool, ID2);
        assertEq(paidBob, 0.025 ether);
    }

    function test_SybilGuard_RevertWhenIdentityCapExceeded() public {
        ArtciPool p = _deployCapped(0, 0.25 ether);
        assertEq(p.maxExposurePerIdentity(), 0.25 ether);
        vm.prank(lp);
        p.depositLiquidity{value: 10 ether}();

        vm.prank(alice);
        p.buyPolicy{value: 0.03 ether}(KAYSERI, ID); // 0.15 cover
        // Same person, different wallet: still the same identityHash → cap applies across wallets.
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.IdentityCapExceeded.selector, ID, 0.3 ether, 0.25 ether));
        p.buyPolicy{value: 0.03 ether}(ANKARA, ID);
        // …and through a sponsor too.
        vm.prank(ngo);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.IdentityCapExceeded.selector, ID, 0.3 ether, 0.25 ether));
        p.buyPolicyFor{value: 0.03 ether}(ANKARA, carol, address(0), ID);
        // Up to the cap is fine; a different identity is independent.
        vm.prank(bob);
        p.buyPolicy{value: 0.02 ether}(ANKARA, ID); // 0.15 + 0.10 = 0.25 = cap
        assertEq(p.identityExposure(ID), 0.25 ether);
        vm.prank(bob);
        p.buyPolicy{value: 0.03 ether}(ANKARA, ID2);

        // Zero identity is rejected (KYC hash is mandatory).
        vm.prank(carol);
        vm.expectRevert(ArtciPool.ZeroIdentity.selector);
        p.buyPolicy{value: 0.01 ether}(KAYSERI, bytes32(0));

        // After a payout the cover is released and the identity can be insured again.
        _report(p, 1, KAYSERI, 7);
        p.settleCellBatch(1, KAYSERI, 10);
        assertEq(p.identityExposure(ID), 0.1 ether);
        vm.prank(alice);
        p.buyPolicy{value: 0.03 ether}(ISTANBUL, ID); // 3x → 0.09 cover, total 0.19
        assertEq(p.identityExposure(ID), 0.19 ether);
    }

    function test_SolvencyGuard_BlocksNewPoliciesBelowThreshold() public {
        ArtciPool p = _deploy(0);
        vm.prank(lp);
        p.depositLiquidity{value: 1 ether}();

        vm.prank(alice);
        p.buyPolicy{value: 0.1 ether}(KAYSERI, ID); // 0.5 cover, balance 1.1
        vm.prank(bob);
        p.buyPolicy{value: 0.06 ether}(ANKARA, ID2); // 0.3 cover, exposure 0.8, balance 1.16
        (uint256 exposure, uint256 available, uint256 util, bool active) = p.solvencyStatus();
        assertEq(exposure, 0.8 ether);
        assertEq(available, 1.16 ether);
        assertEq(util, 6896); // 68.96%
        assertFalse(active);

        // Next sale would push cover to 1.05 of 1.21 = 86.8% > 85% → automatic stop.
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(ArtciPool.SolvencyGuardActive.selector, 1.05 ether, 1.21 ether));
        p.buyPolicy{value: 0.05 ether}(KAYSERI, keccak256("DEMO-TCKN-0003|kyc-salt"));

        // A shortfall (simulated) flips the guard on: even a tiny sale is blocked…
        vm.deal(address(p), 0.9 ether);
        (,, util, active) = p.solvencyStatus();
        assertEq(util, 8888);
        assertTrue(active);
        vm.prank(carol);
        vm.expectPartialRevert(ArtciPool.SolvencyGuardActive.selector);
        p.buyPolicy{value: 0.001 ether}(KAYSERI, keccak256("DEMO-TCKN-0003|kyc-salt"));

        // …but depositLiquidity stays open and re-enables sales automatically.
        vm.prank(lp);
        p.depositLiquidity{value: 1 ether}();
        (,,, active) = p.solvencyStatus();
        assertFalse(active);
        vm.prank(carol);
        p.buyPolicy{value: 0.05 ether}(KAYSERI, keccak256("DEMO-TCKN-0003|kyc-salt"));
        assertEq(p.totalActiveExposure(), 1.05 ether);
    }

    function test_OmoriAftershockSurge_ReducesMultiplier() public {
        assertEq(pool.aftershockWindow(), AFTERSHOCK_WINDOW);
        assertEq(pool.multiplierForCell(KAYSERI), 5);
        assertEq(pool.multiplierForCell(KONYA), 8);

        uint64[] memory cells = new uint64[](2);
        uint8[] memory mmis = new uint8[](2);
        (cells[0], mmis[0]) = (KAYSERI, 7);
        (cells[1], mmis[1]) = (KONYA, 6);
        uint32 surgeEnd = uint32(T0 + pool.SHAKING_FREEZE() + AFTERSHOCK_WINDOW);
        vm.expectEmit(true, false, false, true, address(pool));
        emit ArtciPool.AftershockWindow(1, cells, surgeEnd);
        pool.reportShaking(1, cells, mmis, _sigs(PK1, PK2, _shakingHash(pool, 1, cells, mmis)));
        (,,,,, uint32 aftershockUntil) = pool.cellStates(KAYSERI);
        assertEq(aftershockUntil, surgeEnd);

        // Post-quake lock first (no sales), then the Omori window: fixed 2x cover, any tier.
        vm.warp(T0 + pool.SHAKING_FREEZE());
        assertEq(pool.multiplierForCell(KAYSERI), 2);
        assertEq(pool.multiplierForCell(KONYA), 2);
        uint256 i1 = _buy(alice, KAYSERI, 0.01 ether);
        uint256 i2 = _buy(alice, KONYA, 0.01 ether);
        (, uint96 c1,,,,,) = pool.cellPolicies(KAYSERI, i1);
        (, uint96 c2,,,,,) = pool.cellPolicies(KONYA, i2);
        assertEq(c1, 0.02 ether, "5x tier sells at 2x during aftershocks");
        assertEq(c2, 0.02 ether, "8x tier sells at 2x during aftershocks");
        assertEq(pool.multiplierForCell(ANKARA), 5, "unreported cells keep their tier");

        // Window over → normal tier pricing returns automatically.
        vm.warp(surgeEnd);
        assertEq(pool.multiplierForCell(KAYSERI), 5);
        uint256 i3 = _buy(alice, KAYSERI, 0.01 ether);
        (, uint96 c3,,,,,) = pool.cellPolicies(KAYSERI, i3);
        assertEq(c3, 0.05 ether);
    }
}
