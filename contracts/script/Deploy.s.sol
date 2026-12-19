// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Script, console2} from "forge-std/Script.sol";
import {ArtciPool} from "../src/ArtciPool.sol";
import {ArtciNaiveBenchmark} from "../src/ArtciNaiveBenchmark.sol";

/// @notice Deploys ArtciPool + ArtciNaiveBenchmark to Monad Testnet (chain 10143), seeds liquidity
///         and writes the addresses to deployments/<chainId>.json.
///
/// Required env: DEPLOYER_PRIVATE_KEY, ORACLE_1_PRIVATE_KEY, ORACLE_2_PRIVATE_KEY, ORACLE_3_PRIVATE_KEY
/// Optional env: WAITING_PERIOD (s, default 0 for a fluid demo), RECOVERY_DELAY (s, default 86400),
///               MAX_EXPOSURE_PER_IDENTITY_WEI (default 0.25 MON), AFTERSHOCK_WINDOW (s, default 72h),
///               PROTOCOL_FEE_RECIPIENT (default deployer), POOL_LIQUIDITY_WEI (default 1 MON),
///               BENCHMARK_LIQUIDITY_WEI (default 0.5 MON),
///               EXISTING_BENCHMARK (address: reuse a deployed ArtciNaiveBenchmark instead of deploying one),
///               DEPLOYMENT_FILE (default "<chainId>.json")
contract Deploy is Script {
    // Real H3 resolution-5 cells (h3-js latLngToCell(lat, lng, 5)).
    uint64 internal constant KAYSERI = 599771591739441151; // 852d115bfffffff (medium, default)
    uint64 internal constant ANKARA = 599773917464231935; // 852d3333fffffff (medium, default)
    uint64 internal constant KONYA = 600094599049904127; // 853f6dbbfffffff
    uint64 internal constant KARAMAN = 599771969696563199; // 852d16dbfffffff
    uint64 internal constant ISTANBUL = 599520329710174207; // 851ec903fffffff
    uint64 internal constant HATAY = 599781490565316607; // 852da167fffffff
    uint64 internal constant KAHRAMANMARAS = 599782342042583039; // 852dadcbfffffff
    uint64 internal constant IZMIR = 600094112644857855; // 853f66a7fffffff

    function run() external returns (ArtciPool pool, ArtciNaiveBenchmark bench) {
        uint256 deployerPk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerPk);
        uint256 poolLiquidity = vm.envOr("POOL_LIQUIDITY_WEI", uint256(1 ether));
        uint256 benchLiquidity = vm.envOr("BENCHMARK_LIQUIDITY_WEI", uint256(0.5 ether));
        address existingBench = vm.envOr("EXISTING_BENCHMARK", address(0));

        vm.startBroadcast(deployerPk);
        pool = _newPool(deployer);
        if (poolLiquidity != 0) pool.depositLiquidity{value: poolLiquidity}();
        if (existingBench == address(0)) {
            bench = new ArtciNaiveBenchmark();
            if (benchLiquidity != 0) bench.depositLiquidity{value: benchLiquidity}();
        } else {
            bench = ArtciNaiveBenchmark(existingBench);
        }
        vm.stopBroadcast();

        console2.log("chainId            :", block.chainid);
        console2.log("ArtciPool          :", address(pool));
        console2.log("ArtciNaiveBenchmark:", address(bench));
        _writeDeployment(pool, bench, deployer, poolLiquidity);
    }

    function _newPool(address deployer) internal returns (ArtciPool) {
        address[3] memory oracles = [
            vm.addr(vm.envUint("ORACLE_1_PRIVATE_KEY")),
            vm.addr(vm.envUint("ORACLE_2_PRIVATE_KEY")),
            vm.addr(vm.envUint("ORACLE_3_PRIVATE_KEY"))
        ];
        // Initial hazard tiers (AFAD hazard map inspired): 1 = low (8x), 2 = high / fault line (3x).
        // Kayseri / Ankara keep the default medium tier (5x).
        uint64[] memory cells = new uint64[](6);
        uint8[] memory tiers = new uint8[](6);
        (cells[0], tiers[0]) = (KONYA, 1);
        (cells[1], tiers[1]) = (KARAMAN, 1);
        (cells[2], tiers[2]) = (ISTANBUL, 2);
        (cells[3], tiers[3]) = (HATAY, 2);
        (cells[4], tiers[4]) = (KAHRAMANMARAS, 2);
        (cells[5], tiers[5]) = (IZMIR, 2);
        return new ArtciPool(
            oracles,
            uint32(vm.envOr("WAITING_PERIOD", uint256(0))),
            uint32(vm.envOr("RECOVERY_DELAY", uint256(86_400))),
            vm.envOr("PROTOCOL_FEE_RECIPIENT", deployer),
            vm.envOr("MAX_EXPOSURE_PER_IDENTITY_WEI", uint256(0.25 ether)),
            uint32(vm.envOr("AFTERSHOCK_WINDOW", uint256(72 hours))),
            cells,
            tiers
        );
    }

    function _writeDeployment(ArtciPool pool, ArtciNaiveBenchmark bench, address deployer, uint256 poolLiquidity)
        internal
    {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeAddress(k, "deployer", deployer);
        vm.serializeAddress(k, "protocolFeeRecipient", pool.protocolFeeRecipient());
        vm.serializeUint(k, "waitingPeriod", pool.waitingPeriod());
        vm.serializeUint(k, "recoveryDelay", pool.recoveryDelay());
        vm.serializeUint(k, "poolLiquidityWei", poolLiquidity);
        vm.serializeUint(k, "maxExposurePerIdentity", pool.maxExposurePerIdentity());
        vm.serializeUint(k, "aftershockWindow", pool.aftershockWindow());
        vm.serializeUint(k, "deployBlock", block.number);
        vm.serializeAddress(k, "oracle1", pool.oracle1());
        vm.serializeAddress(k, "oracle2", pool.oracle2());
        vm.serializeAddress(k, "oracle3", pool.oracle3());
        vm.serializeAddress(k, "ArtciNaiveBenchmark", address(bench));
        string memory json = vm.serializeAddress(k, "ArtciPool", address(pool));
        string memory file = vm.envOr("DEPLOYMENT_FILE", string.concat(vm.toString(block.chainid), ".json"));
        vm.writeJson(json, string.concat("./deployments/", file));
    }
}
