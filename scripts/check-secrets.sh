#!/usr/bin/env bash
# Refuse obvious secrets in tracked or about-to-be-tracked files.
# A coarse net, not a substitute for a dedicated scanner before release.
set -euo pipefail
cd "$(dirname "$0")/.."

files=()
while IFS= read -r -d '' f; do
  [ -f "$f" ] && files+=("$f")
done < <(git ls-files -z --cached --others --exclude-standard)

bad=0
for f in "${files[@]}"; do
  case "$f" in
    .env.example) ;;
    .env|.env.*|*/.env|*.pem|*.key|*.zkey|*.ptau|*/keystore/*) echo "FORBIDDEN FILE: $f"; bad=1 ;;
  esac
done

pattern='BEGIN [A-Z ]*PRIVATE KEY'
pattern+='|(PRIVATE_KEY|MNEMONIC|SEED_PHRASE|SECRET_KEY|API_KEY|JWT)[A-Z_]*[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9]'
pattern+='|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}'
if printf '%s\0' "${files[@]}" | grep -zv '^scripts/check-secrets.sh$' | xargs -0 grep -nEI "$pattern"; then
  echo "POSSIBLE SECRET (above)"; bad=1
fi

[ "$bad" -eq 0 ] && echo "secret scan: ${#files[@]} files, nothing found"
exit "$bad"
