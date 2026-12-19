# ARTÇI — contracts (Foundry)

| Contract | Purpose |
|---|---|
| `src/ArtciPool.sol` | Ownerless parametric earthquake pool: per-H3-cell packed `Policy[]`, 2-of-3 ECDSA oracle quorum, P-wave front-run freeze, MMI VI = 50% / VII+ = 100% payouts, push + pull fallback, family recovery, risk tiers (8x / 5x / 3x), 2% protocol fee + 98% LP premium. |
| `src/ArtciNaiveBenchmark.sol` | **Benchmark only.** Same buy → settle workload on a scattered, unpacked `mapping` layout, for a fair gas comparison. |

## Test

```bash
forge test -vvv --gas-report
```

Latest local run: see `reports/forge-test-gas-report.txt` (30 tests: 27 spec tests + 3 extra hardening tests).
Gas numbers from `forge test` use the standard EVM gas schedule; Monad prices cold state access differently, so real Monad numbers come from the testnet replay in Phase 2.

## Deploy + Sourcify verify (Monad Testnet, chain 10143)

1. `cp ../.env.example ../.env` and fill in `DEPLOYER_PRIVATE_KEY` (funded with testnet MON) and the three `ORACLE_*_PRIVATE_KEY`s.
2. `bash deploy.sh` — deploys both contracts, seeds liquidity, writes `deployments/10143.json`, then runs:

```bash
forge verify-contract <ADDRESS> src/ArtciPool.sol:ArtciPool \
  --chain 10143 --verifier sourcify --verifier-url https://sourcify-api-monad.blockvision.org
```
