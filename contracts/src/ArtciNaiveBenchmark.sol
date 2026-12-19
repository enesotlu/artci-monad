// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title ArtciNaiveBenchmark — BENCHMARK ONLY, NOT A PRODUCT CONTRACT
/// @notice Same buy → settle workload as ArtciPool, but with the "obvious" storage layout:
///         a global id counter, an unpacked 5-slot struct in a scattered `mapping(uint256 => ...)`,
///         plus separate per-cell and per-user tracking mappings.
///         It exists only so the gas cost of ArtciPool's packed, contiguous per-cell `Policy[]`
///         layout can be compared against a naive layout under an identical workload.
/// @dev    No oracle quorum: `settleCellBatch` takes the MMI directly. Payouts can only ever go to
///         the recorded policy holders. Do not deposit meaningful value.
contract ArtciNaiveBenchmark {
    struct PolicyData {
        address holder; // slot 0
        uint256 payoutAmount; // slot 1
        uint256 createdAt; // slot 2
        uint256 h3Cell; // slot 3
        uint256 status; // slot 4 (1 = active, 2 = paid, 3 = pending pull)
    }

    uint256 public constant MULTIPLIER = 5;
    uint256 public constant BPS = 10_000;
    uint256 public constant PUSH_GAS = 10_000;

    uint256 public nextPolicyId; // global hot slot (shared by every cell)
    mapping(uint256 id => PolicyData) public policies;
    mapping(uint64 h3Cell => mapping(uint256 => uint256)) public cellPolicyIdAt;
    mapping(uint64 h3Cell => uint256) public cellPolicyCount;
    mapping(uint64 h3Cell => uint256) public cellNextSettle;
    mapping(address => uint256[]) public userPolicies;
    mapping(address => uint256) public pendingClaims;

    event PolicyPurchased(uint64 indexed h3Cell, address indexed holder, uint256 id, uint256 payoutAmount);

    error ZeroValue();
    error InsufficientPoolBalance();
    error MmiBelowThreshold();
    error NothingToClaim();
    error TransferFailed();

    function depositLiquidity() external payable {}

    function buyPolicy(uint64 h3Cell) external payable returns (uint256 id) {
        if (msg.value == 0) revert ZeroValue();
        uint256 payout = msg.value * MULTIPLIER;
        if (address(this).balance < payout) revert InsufficientPoolBalance();

        id = nextPolicyId++;
        policies[id] = PolicyData({
            holder: msg.sender,
            payoutAmount: payout,
            createdAt: block.timestamp,
            h3Cell: h3Cell,
            status: 1
        });
        uint256 n = cellPolicyCount[h3Cell]++;
        cellPolicyIdAt[h3Cell][n] = id;
        userPolicies[msg.sender].push(id);
        emit PolicyPurchased(h3Cell, msg.sender, id, payout);
    }

    function settleCellBatch(uint64 h3Cell, uint8 mmi, uint256 maxCount) external returns (uint256 settled) {
        if (mmi < 6) revert MmiBelowThreshold();
        uint256 rateBps = mmi >= 7 ? BPS : BPS / 2;
        uint256 start = cellNextSettle[h3Cell];
        uint256 stop = cellPolicyCount[h3Cell];
        if (maxCount < stop - start) stop = start + maxCount;

        for (uint256 i = start; i < stop; ++i) {
            PolicyData storage p = policies[cellPolicyIdAt[h3Cell][i]];
            if (p.status != 1 || p.createdAt > block.timestamp) continue;
            uint256 due = (p.payoutAmount * rateBps) / BPS;
            p.status = 2;
            (bool ok,) = p.holder.call{value: due, gas: PUSH_GAS}("");
            if (!ok) {
                p.status = 3;
                pendingClaims[p.holder] += due;
            }
            ++settled;
        }
        cellNextSettle[h3Cell] = stop;
    }

    function claimFallback() external {
        uint256 amount = pendingClaims[msg.sender];
        if (amount == 0) revert NothingToClaim();
        pendingClaims[msg.sender] = 0;
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function getCellPoliciesCount(uint64 h3Cell) external view returns (uint256) {
        return cellPolicyCount[h3Cell];
    }
}
