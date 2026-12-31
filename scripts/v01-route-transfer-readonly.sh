#!/usr/bin/env bash
# V01 local-fork-only read-only route and transfer probe.
# No funding, token approval, signature, transaction broadcast, or execution.
# Usage:
#   FORK_RPC=http://127.0.0.1:8545 bash scripts/v01-route-transfer-readonly.sh
# Optional public intended account:
#   INTENDED_ACCOUNT=0x... FORK_RPC=http://127.0.0.1:8545 \
#     bash scripts/v01-route-transfer-readonly.sh

set -u

FORK_RPC="${FORK_RPC:-http://127.0.0.1:8545}"
BLOCK="${V01_BLOCK:-142317194}"
MOOLAH="0x8F73b65B4caAf64FBA2aF91cC5D4a2A1318E5D8C"
FACTORY="0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865"
QUOTER="0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997"
SWAPROUTER="0x1b81D678ffb9C0263b24A97847620C99d213eB14"
SMART_ROUTER="0x13f4EA83D0bd40E75C8222255bc855a974568Dd4"
USDT="0x55d398326f99059fF775485246999027B3197955"
XAUt="0x21cAef8A43163Eea865baeE23b9C2E327696A3bf"
POOL_500="0x83A0A8A723262651Ae9C54BBbA929F167443bC59"
POOL_2500="0xC655e1A100A084d9ac91C269b0A7cB0E62263fcF"
AMOUNT_IN="100000000000000000000"
QUOTE_SIG='quoteExactInputSingle((address,address,uint256,uint24,uint160))(uint256,uint160,uint32,uint256)'
FAILURES=0

if ! command -v cast >/dev/null 2>&1; then
  echo 'cast=NOT_FOUND; no chain calls were made'
  exit 1
fi

call() {
  local label="$1"
  local status
  shift
  printf '\n=== %s ===\n' "$label"
  cast call "$@" --rpc-url "$FORK_RPC" --block "$BLOCK" 2>&1
  status=$?
  if [ "$status" -ne 0 ]; then
    FAILURES=$((FAILURES + 1))
    printf 'call_failed=%s status=%s\n' "$label" "$status"
  fi
}

read_code() {
  local label="$1"
  local address="$2"
  local output="$3"
  local status
  printf '\n=== %s pinned code ===\n' "$label"
  if cast code "$address" --rpc-url "$FORK_RPC" --block "$BLOCK" --no-proxy >"$output"; then
    printf 'code_saved=%s\n' "$output"
  else
    status=$?
    FAILURES=$((FAILURES + 1))
    printf 'code_read_failed=%s status=%s\n' "$label" "$status"
  fi
}

printf '=== snapshot ===\n'
printf 'chain_id='
cast chain-id --rpc-url "$FORK_RPC" 2>&1 || FAILURES=$((FAILURES + 1))
printf 'latest_block='
cast block-number --rpc-url "$FORK_RPC" 2>&1 || FAILURES=$((FAILURES + 1))
printf 'pinned_timestamp='
cast block "$BLOCK" --field timestamp --rpc-url "$FORK_RPC" 2>&1 || FAILURES=$((FAILURES + 1))

read_code 'SwapRouter' "$SWAPROUTER" /tmp/v01-swaprouter-code.txt
read_code 'QuoterV2' "$QUOTER" /tmp/v01-quoter-v2-code.txt

call 'USDT decimals' "$USDT" 'decimals()(uint8)'
call 'XAUt decimals' "$XAUt" 'decimals()(uint8)'
call 'Moolah paused' "$MOOLAH" 'paused()(bool)'

for CONTRACT in "$QUOTER" "$SWAPROUTER"; do
  call "factory $CONTRACT" "$CONTRACT" 'factory()(address)'
  call "WETH9 $CONTRACT" "$CONTRACT" 'WETH9()(address)'
  call "deployer $CONTRACT" "$CONTRACT" 'deployer()(address)'
done

for FEE in 500 2500; do
  call "factory getPool USDT/XAUt fee=$FEE" "$FACTORY" \
    'getPool(address,address,uint24)(address)' "$USDT" "$XAUt" "$FEE"
  call "QuoterV2 exact input fee=$FEE" "$QUOTER" "$QUOTE_SIG" \
    "($USDT,$XAUt,$AMOUNT_IN,$FEE,0)"
done

call 'XAUt owner' "$XAUt" 'owner()(address)'
LOCAL_ACCOUNT="$(cast rpc eth_accounts --rpc-url "$FORK_RPC" 2>/dev/null | grep -oE '0x[0-9a-fA-F]{40}' | head -n 1 || true)"
if [ -n "$LOCAL_ACCOUNT" ]; then
  call "XAUt isBlocked local account $LOCAL_ACCOUNT" "$XAUt" \
    'isBlocked(address)(bool)' "$LOCAL_ACCOUNT"
  call "XAUt isTrusted local account $LOCAL_ACCOUNT" "$XAUt" \
    'isTrusted(address)(bool)' "$LOCAL_ACCOUNT"
else
  echo 'local_account_check=SKIPPED no Anvil account returned'
fi

for ADDRESS in "$SWAPROUTER" "$SMART_ROUTER" "$POOL_500" "$POOL_2500"; do
  call "XAUt isBlocked $ADDRESS" "$XAUt" 'isBlocked(address)(bool)' "$ADDRESS"
done

if [ -n "${INTENDED_ACCOUNT:-}" ]; then
  call "XAUt isBlocked intended account $INTENDED_ACCOUNT" "$XAUt" \
    'isBlocked(address)(bool)' "$INTENDED_ACCOUNT"
  call "XAUt isTrusted intended account $INTENDED_ACCOUNT" "$XAUt" \
    'isTrusted(address)(bool)' "$INTENDED_ACCOUNT"
  call "USDT balanceOf intended account $INTENDED_ACCOUNT" "$USDT" \
    'balanceOf(address)(uint256)' "$INTENDED_ACCOUNT"
  call "XAUt balanceOf intended account $INTENDED_ACCOUNT" "$XAUt" \
    'balanceOf(address)(uint256)' "$INTENDED_ACCOUNT"
else
  echo 'intended_account_check=SKIPPED set INTENDED_ACCOUNT to a public address'
fi

printf '\nread_only_failures=%s\n' "$FAILURES"
printf 'read_only_script_finished=true\n'
printf 'transaction_submitted=false\n'
