#!/usr/bin/env bash
# Offline check of every evidence bundle (no network): hashes, arithmetic, optimality.
# Exit 0 = VERIFIED_LOCAL or better for every bundle, except the documented PARTIAL
# bundle(s) whose name contains "-group2" (plan stays Approving by design, exit 2).
set -u
cd "$(dirname "$0")/.."
status=0
count=0
out="$(mktemp)"
trap 'rm -f "$out"' EXIT
while IFS= read -r manifest; do
  dir="$(dirname "$manifest")"
  count=$((count + 1))
  node packages/verifier/src/cli.ts "$dir" --offline > "$out" 2>&1
  code=$?
  label="$(head -1 "$out" | cut -c1-60)"
  case "$dir" in
    *-group2*)
      if [ "$code" -ne 2 ]; then echo "FAIL exit=$code (expected 2, PARTIAL by design) $dir"; status=1; else echo "ok   exit=2 PARTIAL by design $dir"; fi ;;
    *)
      if [ "$code" -ne 0 ]; then echo "FAIL exit=$code $label $dir"; status=1; else echo "ok   exit=0 $dir"; fi ;;
  esac
done < <(find evidence -name manifest.json -path "*/evidence/*" -o -name manifest.json -path "evidence/*" | sort)
if [ "$count" -eq 0 ]; then echo "no bundles found under evidence/"; exit 1; fi
echo "checked $count bundle(s)"
exit $status
