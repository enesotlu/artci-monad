#!/usr/bin/env bash
# Deploy ArtciPool + ArtciNaiveBenchmark to Monad Testnet and verify both on Sourcify.
# Usage (from repo root or contracts/):  bash contracts/deploy.sh
# Reads ../.env (repo root). Needs testnet MON on DEPLOYER_PRIVATE_KEY.
set -euo pipefail
cd "$(dirname "$0")"

if [[ -f ../.env ]]; then set -a; source ../.env; set +a; fi
: "${MONAD_RPC_URL:?set MONAD_RPC_URL in .env}"
: "${DEPLOYER_PRIVATE_KEY:?set DEPLOYER_PRIVATE_KEY in .env}"

CHAIN_ID="${MONAD_CHAIN_ID:-10143}"
VERIFIER_URL="https://sourcify-api-monad.blockvision.org/"

forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$MONAD_RPC_URL" \
  --chain-id "$CHAIN_ID" \
  --broadcast \
  --slow

POOL=$(sed -n 's/.*"ArtciPool": *"\(0x[0-9a-fA-F]*\)".*/\1/p' "deployments/${CHAIN_ID}.json")
BENCH=$(sed -n 's/.*"ArtciNaiveBenchmark": *"\(0x[0-9a-fA-F]*\)".*/\1/p' "deployments/${CHAIN_ID}.json")
echo "ArtciPool=$POOL  ArtciNaiveBenchmark=$BENCH"

forge verify-contract "$POOL" src/ArtciPool.sol:ArtciPool \
  --chain "$CHAIN_ID" --verifier sourcify --verifier-url "$VERIFIER_URL"
forge verify-contract "$BENCH" src/ArtciNaiveBenchmark.sol:ArtciNaiveBenchmark \
  --chain "$CHAIN_ID" --verifier sourcify --verifier-url "$VERIFIER_URL"

echo "Explorer: ${NEXT_PUBLIC_EXPLORER_URL:-https://testnet.monadvision.com}/address/$POOL"
