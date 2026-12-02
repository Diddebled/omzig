#!/usr/bin/env bash
# sweep.sh (Kit addition): refresh the whole ledger in one command, for the
# weekly T3 Code schedule or a manual "recalibrate". Mines sessions changed
# since the last run, classifies only new chats (Haiku, capped by
# TASK_ESTIMATOR_MAX_CLASSIFY, default 60 calls), re-slices epics,
# recalibrates, and prints the estimator's score. Resumable and idempotent:
# rerunning it changes nothing when no session changed.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
export CLAUDE_ESTIMATION_DIR="${CLAUDE_ESTIMATION_DIR:-$HOME/.claude/estimation}"
L="$CLAUDE_ESTIMATION_DIR"
if [ ! -f "$L/calibration.json" ]; then
  echo "No ledger at $L. Run task-estimator setup first."; exit 3
fi
scratch=/tmp/claude/task-estimator-backfill
mkdir -p "$scratch/backup"
touch "$L/ledger/estimates.ndjson"
cp "$L"/ledger/*.ndjson "$scratch/backup/" 2>/dev/null || true
node_() { nice -n 19 node --max-old-space-size=2048 "$@"; }

node_ "$here/backfill.mjs" --root "$HOME/.claude/projects" --progress "$scratch/progress.log" 2>&1 | tail -1
node_ "$here/classify.mjs" --concurrency 3 --limit "${TASK_ESTIMATOR_MAX_CLASSIFY:-60}" --progress "$scratch/progress.log" 2>&1 | grep -E 'plan:|calls done|merged' || true
node_ "$here/slice.mjs" --min-chats 6 2>&1 | tail -1 || true
node_ "$here/calibrate.mjs" --ledger "$L/ledger" --out "$L/calibration.json" 2>&1 | tail -1
node_ "$here/score.mjs"
