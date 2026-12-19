#!/usr/bin/env bash
# Deploy ArtciPool v2 (identity hash, Sybil cap, audit receipts, solvency guard, Omori pricing)
# to Monad Testnet with 3 MON liquidity, reuse the existing ArtciNaiveBenchmark, verify on Sourcify.
# Writes deployments/10143-v2.json (v1 stays in deployments/10143.json).
set -euo pipefail
cd "$(dirname "$0")"
if [[ -f ../.env ]]; then set -a; source ../.env; set +a; fi
: "${MONAD_RPC_URL:?set MONAD_RPC_URL in .env}"
: "${DEPLOYER_PRIVATE_KEY:?set DEPLOYER_PRIVATE_KEY in .env}"

CHAIN_ID="${MONAD_CHAIN_ID:-10143}"
VERIFIER_URL="https://sourcify-api-monad.blockvision.org/"
export EXISTING_BENCHMARK="${EXISTING_BENCHMARK:-0x288E15470D4fB69c9B1f7bFb59064CF3c14BE92a}"
export POOL_LIQUIDITY_WEI="${POOL_LIQUIDITY_WEI:-3000000000000000000}"
export DEPLOYMENT_FILE="${CHAIN_ID}-v2.json"

# The public RPC rate-limits hard; pass DEPLOY_RPC_URL to use another Monad testnet endpoint.
RPC="${DEPLOY_RPC_URL:-$MONAD_RPC_URL}"
forge script script/Deploy.s.sol:Deploy --rpc-url "$RPC" --chain-id "$CHAIN_ID" --broadcast --slow

POOL=$(sed -n 's/.*"ArtciPool": *"\(0x[0-9a-fA-F]*\)".*/\1/p' "deployments/${DEPLOYMENT_FILE}")
echo "ArtciPool v2 = $POOL"
forge verify-contract "$POOL" src/ArtciPool.sol:ArtciPool \
  --chain "$CHAIN_ID" --verifier sourcify --verifier-url "$VERIFIER_URL"
