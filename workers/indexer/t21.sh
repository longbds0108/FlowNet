#!/bin/sh
# T21: restart the indexer from an older checkpoint; no duplicate events, balances equal RPC.
set -e
cd "$(dirname "$0")/../.."
STATE=workers/indexer/state
EPOCH=$(node -e "console.log(require('./config/testnet.json').deployment_epoch)")
node workers/indexer/index.ts --reset --page-size 20 --max-pages 2 --json > "$STATE/t21-partial.json" || true
cp "$STATE/$EPOCH.json" "$STATE/t21-old-checkpoint.json"
node workers/indexer/index.ts --page-size 20 --json > "$STATE/t21-full.json"
node workers/indexer/index.ts --from-checkpoint "$STATE/t21-old-checkpoint.json" --page-size 20 --json > "$STATE/t21-rerun.json"
node -e "
const f = require('./$STATE/t21-full.json'), r = require('./$STATE/t21-rerun.json')
const ok = r.events_after === f.events_after && r.duplicates === 0 && r.ok && f.ok
console.log('full run:', f.events_after, 'events; rerun from page-2 checkpoint read', r.events_read_this_run, 'again, ended with', r.events_after, 'events, duplicates', r.duplicates)
console.log(ok ? 'T21 PASS' : 'T21 FAIL'); process.exit(ok ? 0 : 1)"
