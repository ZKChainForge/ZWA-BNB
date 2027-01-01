#!/usr/bin/env bash
# V01 local-fork-only read-only negative route tests.
# Usage: FORK_RPC=http://127.0.0.1:8545 bash scripts/v01-route-negative-readonly.sh
# Only cast call, chain-id, and block reads are used. No transaction is broadcast.

set -u

FORK_RPC="${FORK_RPC:-http://127.0.0.1:8545}"
FACTORY="0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865"
ROUTER="0x1b81D678ffb9C0263b24A97847620C99d213eB14"
USDT="0x55d398326f99059fF775485246999027B3197955"
XAUT="0x21cAef8A43163Eea865baeE23b9C2E327696A3bf"
# Negative-route input only; this is not NVDAB asset approval.
NVDAB="0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436"
TEST="0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266"

BUY_BLOCK=142317196
BUY_TIMESTAMP=1798613598
BUY_DEADLINE=1798617198
BUY_AMOUNT=100000000000000000000
BUY_MIN_OUT=28084
SELL_BLOCK=142317198
SELL_TIMESTAMP=1798614007
SELL_DEADLINE=1798617607
SELL_AMOUNT=28084
SELL_MIN_OUT=99896206814492678266
POST_SELL_BLOCK=142317199
SWAP_SIG='exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))(uint256)'
ZERO_ADDRESS='0x0000000000000000000000000000000000000000'
# Try known tiers, but never assume that a tier has no pool. The selected fee is
# printed and used in the corresponding read-only route call.
NEGATIVE_FEE_TIERS=(500 2500 3000 10000 100 1)

FAILURES=0
EXPECTED_REVERTS=0
SELECTED_NEGATIVE_FEE=''

die() {
  printf 'PREFLIGHT_OR_CONTROL_FAIL: %s\n' "$*" >&2
  exit 1
}

first_word() {
  awk 'NF {print $1; exit}'
}

if ! command -v cast >/dev/null 2>&1; then
  echo 'cast=NOT_FOUND; no chain calls were made' >&2
  exit 1
fi

chain="$(cast chain-id --rpc-url "$FORK_RPC" 2>&1)"
[[ "$chain" == '56' ]] || die "expected chain ID 56, got: $chain"

check_timestamp() {
  local label="$1" block="$2" expected="$3" actual
  actual="$(cast block "$block" --field timestamp --rpc-url "$FORK_RPC" 2>&1 | first_word)"
  [[ "$actual" == "$expected" ]] || die "$label timestamp expected $expected, got: $actual"
  printf 'ok %s timestamp=%s\n' "$label" "$actual"
}

check_timestamp 'BUY' "$BUY_BLOCK" "$BUY_TIMESTAMP"
check_timestamp 'SELL' "$SELL_BLOCK" "$SELL_TIMESTAMP"
post_timestamp="$(cast block "$POST_SELL_BLOCK" --field timestamp --rpc-url "$FORK_RPC" 2>&1 | first_word)"
[[ "$post_timestamp" =~ ^(0x[0-9a-fA-F]+|[0-9]+)$ ]] || die "invalid post-SELL timestamp: $post_timestamp"
(( post_timestamp < SELL_DEADLINE )) || die 'post-SELL deadline is not valid'

expect_uint() {
  local label="$1" expected="$2"
  shift 2
  local output status actual
  output="$(cast call "$@" --rpc-url "$FORK_RPC" 2>&1)"
  status=$?
  [[ $status -eq 0 ]] || die "$label call failed: $output"
  actual="$(printf '%s\n' "$output" | first_word)"
  [[ "$actual" == "$expected" ]] || die "$label expected $expected, got: $actual"
  printf 'ok %s=%s\n' "$label" "$actual"
}

expect_router_value() {
  local label="$1" block="$2" tuple="$3" expected="$4"
  local output status actual
  output="$(cast call "$ROUTER" "$SWAP_SIG" "$tuple" --from "$TEST" --rpc-url "$FORK_RPC" --block "$block" 2>&1)"
  status=$?
  [[ $status -eq 0 ]] || die "$label positive control failed: $output"
  actual="$(printf '%s\n' "$output" | first_word)"
  [[ "$actual" == "$expected" ]] || die "$label expected $expected, got: $actual"
  printf 'ok %s output=%s\n' "$label" "$actual"
}

select_no_pool() {
  local label="$1" token_in="$2" token_out="$3" block="$4"
  local output status pool fee
  for fee in "${NEGATIVE_FEE_TIERS[@]}"; do
    output="$(cast call "$FACTORY" 'getPool(address,address,uint24)(address)' "$token_in" "$token_out" "$fee" --rpc-url "$FORK_RPC" --block "$block" 2>&1)"
    status=$?
    [[ $status -eq 0 ]] || die "$label pool precheck failed at fee $fee: $output"
    pool="$(printf '%s\n' "$output" | first_word)"
    if [[ "$pool" == "$ZERO_ADDRESS" || "$pool" =~ ^0x0+$ ]]; then
      SELECTED_NEGATIVE_FEE="$fee"
      printf 'ok %s no_pool=true fee=%s\n' "$label" "$fee"
      return 0
    fi
    printf 'nonzero_pool=%s fee=%s pool=%s\n' "$label" "$fee" "$pool"
  done
  die "$label no zero-pool fee tier found"
}

expect_revert() {
  local label="$1" block="$2" tuple="$3"
  local output status
  output="$(cast call "$ROUTER" "$SWAP_SIG" "$tuple" --from "$TEST" --rpc-url "$FORK_RPC" --block "$block" 2>&1)"
  status=$?
  printf '\n=== %s ===\n%s\n' "$label" "$output"
  if [ "$status" -eq 0 ]; then
    printf 'unexpected_success=%s\n' "$label" >&2
    FAILURES=$((FAILURES + 1))
    return
  fi
  if printf '%s' "$output" | grep -Eiq 'execution reverted|TooLittleReceived|PriceSlippageCheck|Transaction too old|ERC20: insufficient|insufficient balance|insufficient allowance'; then
    EXPECTED_REVERTS=$((EXPECTED_REVERTS + 1))
    printf 'expected_revert=%s\n' "$label"
  else
    printf 'unexpected_error=%s (RPC or non-revert error)\n' "$label" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

# Positive controls and state prechecks must pass before negative results are meaningful.
expect_uint 'BUY USDT balance' "$BUY_AMOUNT" "$USDT" 'balanceOf(address)(uint256)' "$TEST" --block "$BUY_BLOCK"
expect_uint 'BUY USDT allowance' "$BUY_AMOUNT" "$USDT" 'allowance(address,address)(uint256)' "$TEST" "$ROUTER" --block "$BUY_BLOCK"
expect_uint 'SELL XAUt balance' "$SELL_AMOUNT" "$XAUT" 'balanceOf(address)(uint256)' "$TEST" --block "$SELL_BLOCK"
expect_uint 'SELL XAUt allowance' "$SELL_AMOUNT" "$XAUT" 'allowance(address,address)(uint256)' "$TEST" "$ROUTER" --block "$SELL_BLOCK"
expect_uint 'post-SELL XAUt balance' 0 "$XAUT" 'balanceOf(address)(uint256)' "$TEST" --block "$POST_SELL_BLOCK"
expect_uint 'post-SELL XAUt allowance' 0 "$XAUT" 'allowance(address,address)(uint256)' "$TEST" "$ROUTER" --block "$POST_SELL_BLOCK"

expect_router_value 'BUY positive control' "$BUY_BLOCK" "($USDT,$XAUT,500,$TEST,$BUY_DEADLINE,$BUY_AMOUNT,$BUY_MIN_OUT,0)" "$BUY_MIN_OUT"
expect_router_value 'SELL positive control' "$SELL_BLOCK" "($XAUT,$USDT,500,$TEST,$SELL_DEADLINE,$SELL_AMOUNT,$SELL_MIN_OUT,0)" "$SELL_MIN_OUT"

expect_revert 'BUY minimum output plus one' "$BUY_BLOCK" "($USDT,$XAUT,500,$TEST,$BUY_DEADLINE,$BUY_AMOUNT,28085,0)"
expect_revert 'BUY expired deadline' "$BUY_BLOCK" "($USDT,$XAUT,500,$TEST,$((BUY_TIMESTAMP - 1)),$BUY_AMOUNT,$BUY_MIN_OUT,0)"

select_no_pool 'BUY wrong-token route' "$USDT" "$NVDAB" "$BUY_BLOCK"
BUY_NEGATIVE_FEE="$SELECTED_NEGATIVE_FEE"
expect_revert 'BUY wrong token' "$BUY_BLOCK" "($USDT,$NVDAB,$BUY_NEGATIVE_FEE,$TEST,$BUY_DEADLINE,$BUY_AMOUNT,1,0)"

expect_revert 'SELL minimum output plus one' "$SELL_BLOCK" "($XAUT,$USDT,500,$TEST,$SELL_DEADLINE,$SELL_AMOUNT,99896206814492678267,0)"
expect_revert 'SELL expired deadline' "$SELL_BLOCK" "($XAUT,$USDT,500,$TEST,$((SELL_TIMESTAMP - 1)),$SELL_AMOUNT,$SELL_MIN_OUT,0)"

select_no_pool 'SELL wrong-token route' "$XAUT" "$NVDAB" "$SELL_BLOCK"
SELL_NEGATIVE_FEE="$SELECTED_NEGATIVE_FEE"
expect_revert 'SELL wrong token' "$SELL_BLOCK" "($XAUT,$NVDAB,$SELL_NEGATIVE_FEE,$TEST,$SELL_DEADLINE,$SELL_AMOUNT,1,0)"
expect_revert 'SELL post-state insufficient XAUt' "$POST_SELL_BLOCK" "($XAUT,$USDT,500,$TEST,$SELL_DEADLINE,$SELL_AMOUNT,$SELL_MIN_OUT,0)"

printf '\nexpected_reverts=%s\n' "$EXPECTED_REVERTS"
printf 'failures=%s\n' "$FAILURES"
printf 'transaction_submitted=false\n'
[[ "$EXPECTED_REVERTS" -eq 7 && "$FAILURES" -eq 0 ]] || exit 1
