#!/usr/bin/env bash
# Run every check at the same time and report each result. The checks share no
# mutable state: forge alone writes contracts/out, and circuit tests use a
# private temporary directory.
set -uo pipefail
cd "$(dirname "$0")/.."

logs=build/test-logs
mkdir -p "$logs"

names=(typecheck vectors groups typescript circuits solidity solidity-format cast independent secrets)
commands=(
  "npx --no-install tsc --noEmit -p tsconfig.json"
  "node scripts/generate-vectors.ts --check"
  "node scripts/interface-groups.ts --check"
  "node --test tests/*.test.ts"
  "node --test tests/circuits/*.test.ts"
  "forge test"
  "forge fmt --check contracts/src contracts/test shared/solidity"
  "node scripts/verify-vectors-cast.ts"
  "python3 -I scripts/verify-vectors-independent.py"
  "node scripts/check-secrets.ts"
)

pids=()
for i in "${!names[@]}"; do
  bash -c "${commands[$i]}" >"$logs/${names[$i]}.log" 2>&1 &
  pids+=($!)
done

failed=0
for i in "${!names[@]}"; do
  if wait "${pids[$i]}"; then status=PASS; else status=FAIL; failed=1; fi
  detail=$(grep -hE '^ℹ (tests|pass|fail|skipped) |tests passed|cross-check:|secret scan:|independent python:|interface groups:' \
    "$logs/${names[$i]}.log" | sed 's/^ℹ //' | paste -sd ' ' -)
  printf '%-4s  %-16s %s\n' "$status" "${names[$i]}" "$detail"
  if [ "$status" = FAIL ]; then tail -n 40 "$logs/${names[$i]}.log"; fi
done
exit "$failed"
