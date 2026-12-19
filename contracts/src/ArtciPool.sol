// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title ARTÇI — Ownerless parametric earthquake emergency-cash pool
/// @notice "DASK evinizi öder. ARTÇI ilk 72 saatinizi öder."
///         Policies are bought per H3 cell. A 2-of-3 oracle committee reports measured shaking
///         intensity (MMI). MMI VI pays 50%, MMI VII+ pays 100% of the policy's payout amount,
///         with no claims adjuster and no form.
/// @dev    There is NO owner, admin, pause, sweep, upgrade or admin-withdraw path.
///         Every policy of a cell lives in one contiguous `Policy[]` (2 packed slots / policy)
///         and every cell has its own single-slot `CellState`, so purchases in different cells
///         never write a shared storage slot.
contract ArtciPool {
    // ─────────────────────────────────────────────────────────────── Types

    enum PolicyStatus {
        Active,
        Paid,
        FallbackPending
    }

    /// @dev slot 0: holder (20) + payoutAmount (12) | slot 1: createdAt (4) + status (1) + flags (1)
    struct Policy {
        address holder;
        uint96 payoutAmount;
        uint32 createdAt;
        uint8 status;
        uint8 flags; // bit0 = has recovery address (avoids a cold SLOAD in the settle loop)
    }

    /// @dev 8 + 4 + 4 + 15 + 1 = 32 bytes → exactly one storage slot per cell.
    struct CellState {
        uint64 freezeUntil;
        uint32 policyCount;
        uint32 nextSettleIndex;
        uint120 totalExposure;
        uint8 riskTier;
    }

    struct FallbackClaim {
        uint128 amount;
        uint64 unlockAt;
        address recovery;
    }

    /// @dev Per-cell premium ledger (one slot) so `buyPolicy` touches no global slot.
    struct CellPremium {
        uint128 protocolFeesPending;
        uint128 lpPremiumPending;
    }

    // ─────────────────────────────────────────────────────────────── Constants

    uint256 public constant MIN_LIQUIDITY = 0.001 ether;
    uint256 public constant PROTOCOL_FEE_BPS = 200; // 2%
    uint256 public constant BPS = 10_000;
    uint64 public constant SHAKING_FREEZE = 1 hours;
    uint64 public constant MAX_FREEZE = 1 days;
    uint8 public constant MMI_HALF_PAYOUT = 6;
    uint8 public constant MMI_FULL_PAYOUT = 7;
    uint8 public constant MAX_MMI = 12;
    uint256 public constant PUSH_GAS = 10_000;

    uint8 public constant TIER_MEDIUM = 0; // 5x — e.g. Kayseri, Ankara (default)
    uint8 public constant TIER_LOW = 1; // 8x — e.g. Konya, Karaman
    uint8 public constant TIER_HIGH = 2; // 3x — fault line: İstanbul, Hatay, Kahramanmaraş, İzmir

    uint8 private constant FLAG_HAS_RECOVERY = 1;

    // ─────────────────────────────────────────────────────────────── Immutables

    address public immutable oracle1;
    address public immutable oracle2;
    address public immutable oracle3;
    uint32 public immutable waitingPeriod;
    uint32 public immutable recoveryDelay;
    address public immutable protocolFeeRecipient;

    // ─────────────────────────────────────────────────────────────── Storage

    mapping(uint64 h3Cell => Policy[]) public cellPolicies;
    mapping(uint64 h3Cell => mapping(uint256 => address)) public policyRecovery;
    mapping(uint64 h3Cell => CellState) public cellStates;
    mapping(uint64 h3Cell => CellPremium) public cellPremiums;

    mapping(uint64 eventId => bool) public processedEvents;
    mapping(uint64 eventId => uint64) public eventTimestamps;
    mapping(uint64 eventId => mapping(uint64 h3Cell => uint8)) public eventCellMmi;
    mapping(uint64 eventId => bool) public processedPWaveEvents;
    mapping(uint64 nonce => bool) public usedRiskNonces;

    mapping(address => uint256) public lpBalances;
    mapping(address => FallbackClaim) public fallbackClaims;

    uint256 public totalLiquidity;
    uint256 public totalProtocolFees; // realised (claimed) protocol revenue
    uint256 public totalPremiumYieldForLPs; // realised (synced) LP premium yield
    uint256 public totalFallbackOwed; // reserved for pull claims, never used for new payouts

    bool private transient _locked;

    // ─────────────────────────────────────────────────────────────── Events

    event LiquidityDeposited(address indexed provider, uint256 amount);
    event PolicyPurchased(uint64 indexed h3Cell, address indexed beneficiary, uint256 policyIndex, uint256 payoutAmount);
    event PWaveFrozen(uint64 indexed eventId, uint64[] cells, uint64 until);
    event ShakingReported(uint64 indexed eventId, uint64[] cells, uint8[] mmiLevels);
    event PolicyPaid(uint64 indexed h3Cell, uint256 indexed policyIndex, address indexed holder, uint256 amount);
    event PolicyFallbackPending(uint64 indexed h3Cell, uint256 indexed policyIndex, address indexed holder, uint256 amount);
    event PolicySkipped(uint64 indexed h3Cell, uint256 indexed policyIndex);
    event BatchSettled(uint64 indexed eventId, uint64 indexed h3Cell, uint256 settled, uint256 nextIndex, uint256 paidTotal);
    event FallbackClaimed(address indexed beneficiary, address indexed to, uint256 amount);
    event RecoveryClaimed(address indexed beneficiary, address indexed recovery, uint256 amount);
    event RiskTiersUpdated(uint64 indexed nonce, uint64[] cells, uint8[] tiers);
    event ProtocolFeesClaimed(uint256 fees, uint256 lpYieldSynced);

    // ─────────────────────────────────────────────────────────────── Errors

    error InvalidConfig();
    error LiquidityTooLow();
    error ZeroValue();
    error ZeroBeneficiary();
    error CellFrozen(uint64 until);
    error InsufficientPoolBalance(uint256 available, uint256 required);
    error PayoutOverflow();
    error LengthMismatch();
    error EmptyCells();
    error InvalidTier(uint8 tier);
    error InvalidMmi(uint8 mmi);
    error InvalidFreezeDuration();
    error NonceUsed();
    error EventAlreadyProcessed();
    error EventNotProcessed();
    error MmiBelowThreshold(uint8 mmi);
    error InsufficientSignatures();
    error InvalidSignature();
    error UnauthorizedSigner(address signer);
    error DuplicateSigner(address signer);
    error NothingToClaim();
    error NotRecoveryAddress();
    error RecoveryLocked(uint64 unlockAt);
    error TransferFailed();
    error Reentrancy();

    // ─────────────────────────────────────────────────────────────── Modifiers

    modifier nonReentrant() {
        if (_locked) revert Reentrancy();
        _locked = true;
        _;
        _locked = false;
    }

    // ─────────────────────────────────────────────────────────────── Constructor

    constructor(
        address[3] memory oracles_,
        uint32 waitingPeriod_,
        uint32 recoveryDelay_,
        address protocolFeeRecipient_,
        uint64[] memory initialCells,
        uint8[] memory initialTiers
    ) {
        if (
            oracles_[0] == address(0) || oracles_[1] == address(0) || oracles_[2] == address(0)
                || oracles_[0] == oracles_[1] || oracles_[0] == oracles_[2] || oracles_[1] == oracles_[2]
                || protocolFeeRecipient_ == address(0)
        ) revert InvalidConfig();
        if (initialCells.length != initialTiers.length) revert LengthMismatch();

        oracle1 = oracles_[0];
        oracle2 = oracles_[1];
        oracle3 = oracles_[2];
        waitingPeriod = waitingPeriod_;
        recoveryDelay = recoveryDelay_;
        protocolFeeRecipient = protocolFeeRecipient_;

        for (uint256 i; i < initialCells.length; ++i) {
            if (initialTiers[i] > TIER_HIGH) revert InvalidTier(initialTiers[i]);
            cellStates[initialCells[i]].riskTier = initialTiers[i];
        }
    }

    // ─────────────────────────────────────────────────────────────── Liquidity

    /// @notice Add relief liquidity. There is intentionally no admin withdrawal of this capital.
    function depositLiquidity() external payable {
        if (msg.value < MIN_LIQUIDITY) revert LiquidityTooLow();
        lpBalances[msg.sender] += msg.value;
        totalLiquidity += msg.value;
        emit LiquidityDeposited(msg.sender, msg.value);
    }

    // ─────────────────────────────────────────────────────────────── Policies

    /// @notice Buy a policy for yourself in `h3Cell`. 2% protocol fee, 98% grows the pool.
    function buyPolicy(uint64 h3Cell) external payable returns (uint256) {
        uint256 fee = (msg.value * PROTOCOL_FEE_BPS) / BPS;
        return _buy(h3Cell, msg.sender, address(0), fee);
    }

    /// @notice A municipality / NGO / fintech opens a policy for a citizen without a wallet,
    ///         optionally with a family `recoveryAddress`. Sponsored purchases
    ///         (beneficiary != msg.sender) pay 0% protocol fee.
    function buyPolicyFor(uint64 h3Cell, address beneficiary, address recoveryAddress)
        external
        payable
        returns (uint256)
    {
        if (beneficiary == address(0)) revert ZeroBeneficiary();
        uint256 fee = beneficiary == msg.sender ? (msg.value * PROTOCOL_FEE_BPS) / BPS : 0;
        return _buy(h3Cell, beneficiary, recoveryAddress, fee);
    }

    function _buy(uint64 h3Cell, address beneficiary, address recoveryAddress, uint256 fee)
        internal
        returns (uint256 policyIndex)
    {
        if (msg.value == 0) revert ZeroValue();
        CellState storage cs = cellStates[h3Cell];
        if (block.timestamp < cs.freezeUntil) revert CellFrozen(cs.freezeUntil);

        uint256 payout = msg.value * multiplierForTier(cs.riskTier);
        if (payout > type(uint96).max) revert PayoutOverflow();

        // Read-only use of totalFallbackOwed: no write to a shared slot on the purchase path.
        uint256 available = address(this).balance - totalFallbackOwed;
        if (available < payout) revert InsufficientPoolBalance(available, payout);

        Policy[] storage list = cellPolicies[h3Cell];
        policyIndex = list.length;
        uint8 flags;
        if (recoveryAddress != address(0)) {
            flags = FLAG_HAS_RECOVERY;
            policyRecovery[h3Cell][policyIndex] = recoveryAddress;
        }
        list.push(
            Policy({
                holder: beneficiary,
                // forge-lint: disable-next-line(unsafe-typecast) -- checked against type(uint96).max above
                payoutAmount: uint96(payout),
                createdAt: uint32(block.timestamp),
                status: uint8(PolicyStatus.Active),
                flags: flags
            })
        );

        cs.policyCount += 1;
        // forge-lint: disable-next-line(unsafe-typecast) -- payout <= type(uint96).max (checked above)
        cs.totalExposure += uint120(payout);

        CellPremium storage prem = cellPremiums[h3Cell];
        // forge-lint: disable-next-line(unsafe-typecast) -- fee < payout <= type(uint96).max
        prem.protocolFeesPending += uint128(fee);
        // forge-lint: disable-next-line(unsafe-typecast) -- msg.value - fee < payout <= type(uint96).max
        prem.lpPremiumPending += uint128(msg.value - fee);

        emit PolicyPurchased(h3Cell, beneficiary, policyIndex, payout);
    }

    function multiplierForTier(uint8 tier) public pure returns (uint256) {
        if (tier == TIER_LOW) return 8;
        if (tier == TIER_HIGH) return 3;
        return 5;
    }

    // ─────────────────────────────────────────────────────────────── Oracle reports

    /// @notice P-wave early warning: instantly stop new policy sales in the affected cells
    ///         (seismic front-running lock). Requires 2-of-3 oracle signatures.
    function reportPWaveFreeze(uint64 eventId, uint64[] calldata cells, uint64 freezeDuration, bytes[] calldata sigs)
        external
    {
        if (cells.length == 0) revert EmptyCells();
        if (freezeDuration == 0 || freezeDuration > MAX_FREEZE) revert InvalidFreezeDuration();
        if (processedPWaveEvents[eventId]) revert EventAlreadyProcessed();
        _verifyQuorum(keccak256(abi.encode(block.chainid, address(this), "PWAVE", eventId, cells, freezeDuration)), sigs);

        processedPWaveEvents[eventId] = true;
        uint64 until = uint64(block.timestamp) + freezeDuration;
        for (uint256 i; i < cells.length; ++i) {
            CellState storage cs = cellStates[cells[i]];
            if (until > cs.freezeUntil) cs.freezeUntil = until;
        }
        emit PWaveFrozen(eventId, cells, until);
    }

    /// @notice Report measured shaking intensity per cell. Requires 2-of-3 oracle signatures.
    function reportShaking(uint64 eventId, uint64[] calldata cells, uint8[] calldata mmiLevels, bytes[] calldata sigs)
        external
    {
        if (processedEvents[eventId]) revert EventAlreadyProcessed();
        if (cells.length != mmiLevels.length) revert LengthMismatch();
        if (cells.length == 0) revert EmptyCells();
        _verifyQuorum(keccak256(abi.encode(block.chainid, address(this), "SHAKING", eventId, cells, mmiLevels)), sigs);

        processedEvents[eventId] = true;
        eventTimestamps[eventId] = uint64(block.timestamp);
        uint64 until = uint64(block.timestamp) + SHAKING_FREEZE;
        for (uint256 i; i < cells.length; ++i) {
            if (mmiLevels[i] > MAX_MMI) revert InvalidMmi(mmiLevels[i]);
            eventCellMmi[eventId][cells[i]] = mmiLevels[i];
            CellState storage cs = cellStates[cells[i]];
            if (until > cs.freezeUntil) cs.freezeUntil = until;
        }
        emit ShakingReported(eventId, cells, mmiLevels);
    }

    /// @notice Update hazard-map risk tiers. No owner: only a 2-of-3 oracle quorum, single-use nonce.
    function setCellRiskTiers(uint64[] calldata cells, uint8[] calldata tiers, uint64 nonce, bytes[] calldata sigs)
        external
    {
        if (cells.length != tiers.length) revert LengthMismatch();
        if (usedRiskNonces[nonce]) revert NonceUsed();
        _verifyQuorum(keccak256(abi.encode(block.chainid, address(this), "RISK", cells, tiers, nonce)), sigs);

        usedRiskNonces[nonce] = true;
        for (uint256 i; i < cells.length; ++i) {
            if (tiers[i] > TIER_HIGH) revert InvalidTier(tiers[i]);
            cellStates[cells[i]].riskTier = tiers[i];
        }
        emit RiskTiersUpdated(nonce, cells, tiers);
    }

    // ─────────────────────────────────────────────────────────────── Settlement

    /// @notice Permissionless: anyone can settle up to `maxCount` policies of a cell for an event.
    function settleCellBatch(uint64 eventId, uint64 h3Cell, uint256 maxCount)
        external
        nonReentrant
        returns (uint256 settled)
    {
        if (!processedEvents[eventId]) revert EventNotProcessed();
        uint8 mmi = eventCellMmi[eventId][h3Cell];
        if (mmi < MMI_HALF_PAYOUT) revert MmiBelowThreshold(mmi);
        Batch memory b;
        b.rateBps = mmi >= MMI_FULL_PAYOUT ? BPS : BPS / 2;
        b.eventTs = eventTimestamps[eventId];
        b.wait = waitingPeriod;

        CellState storage cs = cellStates[h3Cell];
        Policy[] storage list = cellPolicies[h3Cell];
        uint256 start = cs.nextSettleIndex;
        uint256 stop = list.length;
        if (maxCount < stop - start) stop = start + maxCount;

        // Pass 1: find the cut-off (policies bought after the event are never touched)
        //         and the total amount due in this batch.
        uint256 totalDue;
        for (uint256 i = start; i < stop; ++i) {
            Policy storage p = list[i];
            uint256 createdAt = p.createdAt;
            if (createdAt > b.eventTs) {
                stop = i;
                break;
            }
            if (p.status != uint8(PolicyStatus.Active) || createdAt + b.wait > b.eventTs) continue;
            totalDue += (uint256(p.payoutAmount) * b.rateBps) / BPS;
        }

        // Pro-rata solvency: never promise more than the unreserved balance.
        uint256 available = address(this).balance - totalFallbackOwed;
        (b.num, b.den) = totalDue > available ? (available, totalDue) : (1, 1);

        // Pass 2: pay (storage now warm).
        for (uint256 i = start; i < stop; ++i) {
            _settleOne(list[i], h3Cell, i, b);
        }

        // forge-lint: disable-next-line(unsafe-typecast) -- stop <= cs.policyCount (uint32)
        cs.nextSettleIndex = uint32(stop);
        cs.totalExposure -= uint120(b.exposureReleased);
        if (b.newlyOwed != 0) totalFallbackOwed += b.newlyOwed;
        settled = b.settled;
        emit BatchSettled(eventId, h3Cell, settled, stop, b.paidTotal);
    }

    struct Batch {
        uint256 rateBps;
        uint256 eventTs;
        uint256 wait;
        uint256 num;
        uint256 den;
        uint256 exposureReleased;
        uint256 paidTotal;
        uint256 newlyOwed;
        uint256 settled;
    }

    function _settleOne(Policy storage p, uint64 h3Cell, uint256 idx, Batch memory b) private {
        if (p.status != uint8(PolicyStatus.Active)) return;
        uint256 payout = p.payoutAmount;
        b.exposureReleased += payout;
        if (uint256(p.createdAt) + b.wait > b.eventTs) {
            emit PolicySkipped(h3Cell, idx);
            return;
        }
        // forge-lint: disable-next-line(divide-before-multiply) -- floor first so the scaled sum can never exceed `available`
        uint256 due = (payout * b.rateBps / BPS) * b.num / b.den;
        b.paidTotal += due;
        b.newlyOwed += _deliver(p, h3Cell, idx, due);
        ++b.settled;
    }

    /// @dev Push with a 10k gas stipend; on failure (or when a family recovery address exists)
    ///      the amount is booked to the pull ledger. Returns the amount booked to the ledger.
    function _deliver(Policy storage p, uint64 h3Cell, uint256 idx, uint256 due) private returns (uint256) {
        address holder = p.holder;
        address recovery;
        if (p.flags & FLAG_HAS_RECOVERY != 0) {
            recovery = policyRecovery[h3Cell][idx];
        } else {
            p.status = uint8(PolicyStatus.Paid);
            (bool ok,) = holder.call{value: due, gas: PUSH_GAS}("");
            if (ok) {
                emit PolicyPaid(h3Cell, idx, holder, due);
                return 0;
            }
        }
        // Policies with a recovery address go to the pull ledger: the beneficiary can claim at
        // once, the family address only after `recoveryDelay` (phone lost under rubble).
        p.status = uint8(PolicyStatus.FallbackPending);
        FallbackClaim storage c = fallbackClaims[holder];
        // forge-lint: disable-next-line(unsafe-typecast) -- due <= payout <= type(uint96).max
        c.amount += uint128(due);
        c.unlockAt = uint64(block.timestamp) + recoveryDelay;
        if (recovery != address(0)) c.recovery = recovery;
        emit PolicyFallbackPending(h3Cell, idx, holder, due);
        return due;
    }

    // ─────────────────────────────────────────────────────────────── Pull claims

    function claimFallback() external nonReentrant {
        _claimFallback(payable(msg.sender));
    }

    /// @notice For holders (e.g. contract wallets) that cannot receive the native token themselves.
    function claimFallbackTo(address payable to) external nonReentrant {
        if (to == address(0)) revert ZeroBeneficiary();
        _claimFallback(to);
    }

    function _claimFallback(address payable to) private {
        FallbackClaim storage c = fallbackClaims[msg.sender];
        uint256 amount = c.amount;
        if (amount == 0) revert NothingToClaim();
        c.amount = 0;
        totalFallbackOwed -= amount;
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit FallbackClaimed(msg.sender, to, amount);
    }

    /// @notice A family member registered as recovery address rescues a pending payout after the delay.
    function claimByRecovery(address beneficiary) external nonReentrant {
        FallbackClaim storage c = fallbackClaims[beneficiary];
        uint256 amount = c.amount;
        if (amount == 0) revert NothingToClaim();
        if (c.recovery != msg.sender) revert NotRecoveryAddress();
        if (block.timestamp < c.unlockAt) revert RecoveryLocked(c.unlockAt);
        c.amount = 0;
        totalFallbackOwed -= amount;
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit RecoveryClaimed(beneficiary, msg.sender, amount);
    }

    // ─────────────────────────────────────────────────────────────── Protocol revenue

    /// @notice Permissionless sweep of accrued 2% fees of `cells` to the immutable fee recipient.
    ///         Also syncs the 98% LP premium yield of those cells into the global counter.
    ///         Fees are subordinate to claims: they are only paid out of unreserved balance.
    function claimProtocolFees(uint64[] calldata cells) external nonReentrant returns (uint256 fees) {
        uint256 lpYield;
        for (uint256 i; i < cells.length; ++i) {
            CellPremium storage prem = cellPremiums[cells[i]];
            fees += prem.protocolFeesPending;
            lpYield += prem.lpPremiumPending;
            delete cellPremiums[cells[i]];
        }
        totalProtocolFees += fees;
        totalPremiumYieldForLPs += lpYield;
        if (fees != 0) {
            uint256 available = address(this).balance - totalFallbackOwed;
            if (available < fees) revert InsufficientPoolBalance(available, fees);
            (bool ok,) = protocolFeeRecipient.call{value: fees}("");
            if (!ok) revert TransferFailed();
        }
        emit ProtocolFeesClaimed(fees, lpYield);
    }

    // ─────────────────────────────────────────────────────────────── Views

    function getCellPoliciesCount(uint64 h3Cell) external view returns (uint256) {
        return cellPolicies[h3Cell].length;
    }

    function getOracles() external view returns (address[3] memory) {
        return [oracle1, oracle2, oracle3];
    }

    function getPoolStats()
        external
        view
        returns (
            uint256 balance,
            uint256 liquidity,
            uint256 protocolFees,
            uint256 premiumYieldForLPs,
            uint256 fallbackOwed
        )
    {
        return (address(this).balance, totalLiquidity, totalProtocolFees, totalPremiumYieldForLPs, totalFallbackOwed);
    }

    /// @notice Pending (not yet swept) fee and LP-premium totals for a set of cells.
    function getPendingPremiums(uint64[] calldata cells) external view returns (uint256 fees, uint256 lpYield) {
        for (uint256 i; i < cells.length; ++i) {
            CellPremium memory prem = cellPremiums[cells[i]];
            fees += prem.protocolFeesPending;
            lpYield += prem.lpPremiumPending;
        }
    }

    // ─────────────────────────────────────────────────────────────── Signatures

    function _verifyQuorum(bytes32 structHash, bytes[] calldata sigs) private view {
        if (sigs.length < 2) revert InsufficientSignatures();
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", structHash));
        uint256 seen;
        for (uint256 i; i < sigs.length; ++i) {
            address signer = _recover(digest, sigs[i]);
            uint256 bit;
            if (signer == oracle1) bit = 1;
            else if (signer == oracle2) bit = 2;
            else if (signer == oracle3) bit = 4;
            else revert UnauthorizedSigner(signer);
            if (seen & bit != 0) revert DuplicateSigner(signer);
            seen |= bit;
        }
        // sigs.length >= 2 and every signer distinct & authorised ⇒ quorum of ≥ 2 reached.
    }

    function _recover(bytes32 digest, bytes calldata sig) private pure returns (address signer) {
        if (sig.length != 65) revert InvalidSignature();
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        // Reject malleable signatures (EIP-2).
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) revert InvalidSignature();
        if (v != 27 && v != 28) revert InvalidSignature();
        signer = ecrecover(digest, v, r, s);
        if (signer == address(0)) revert InvalidSignature();
    }
}
