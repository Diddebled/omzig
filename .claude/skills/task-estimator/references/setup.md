# Setup

Run once per machine. The ledger is shared by every project. If `$LEDGER/ledger/tasks.ndjson` already has rows, this is a recalibrate, not a setup.

## 1. Ask before reading anything

Tell the user, in chat, and wait for a yes:

- It reads Claude Code transcripts under `~/.claude/projects/` on this machine only.
- Stored: task shape and durations (rounds, hours, files, repos, commits), not conversation text.
- The only thing that leaves the machine is one Haiku call per real session, through `claude -p`, the same place their sessions already go. Step 3 prints the exact token count first.
- Undo: `rm -rf ~/.claude/estimation`.

Offer to limit it to one project by pointing `--root` at a single folder under `~/.claude/projects/`.

## 2. Mine the transcripts (local, no tokens)

```bash
mkdir -p ~/.claude/estimation/ledger && touch ~/.claude/estimation/ledger/estimates.ndjson
nice -n 19 node --max-old-space-size=2048 $SKILL/scripts/backfill.mjs --root ~/.claude/projects
```

It reads files one at a time and skips sessions under 5 KB, plus unchanged ones on reruns. Repos are named after the git checkout that holds each path, so T3 Code worktrees count toward their main repo. Permission probes, `/tmp` sessions, and T3 Code's own title-generation sessions are flagged `noise` and kept out of every quantile.

## 3. Classify (Haiku, costs tokens)

```bash
node $SKILL/scripts/classify.mjs --estimate-only
```

Show the user the printed call count, tokens, and cost, and run it only once they agree:

```bash
nice -n 19 node $SKILL/scripts/classify.mjs --concurrency 3
```

It skips noise sessions and resumes if interrupted. Outcome comes from artifacts where they exist: a commit or PR marks a task shipped, whatever the classifier said.

The optional audit re-judges a sample (1 in 5 plus the hardest rows) with Sonnet, each call reading the task and up to six of its chats, to measure how far the classifier can be trusted. Offer it once the ledger has 50+ real tasks: `node $SKILL/scripts/audit.mjs --plan-only` shows what it would sample, then `--rate 5` runs it. A field that agrees below 80% is marked unreliable in `calibration.json`, and `quote.mjs` says so.

## 4. Slice and calibrate

```bash
node $SKILL/scripts/slice.mjs --min-chats 6
node $SKILL/scripts/calibrate.mjs --ledger ~/.claude/estimation/ledger --out ~/.claude/estimation/calibration.json
```

Tell the user how many tasks are quotable, which classes have passed n=5 and n=10, and that classes below n=5 will quote from the population prior and say so.

## 5. Keep it current

Recording happens in a weekly sweep rather than after every task, which keeps it out of every session's context.

**In T3 Code** (the `t3-code` tools are available), create the schedule with `schedule_task`, binding it to the current thread so the weekly report lands there:

- `title`: `Task estimator sweep`
- `schedule`: `{"type":"fixed_time","timeOfDay":"09:00","weekdays":[1]}`
- `prompt`: `Run: bash <absolute path to $SKILL>/scripts/sweep.sh. Reply with only the per-axis bias and coverage lines, the quotes awaiting actuals, and any error, in 10 lines or fewer. Change nothing else.`

Report the returned schedule and `nextRunAt`. Each run is one short agent turn plus at most 60 Haiku calls. To change or stop it, use `list_scheduled_tasks`, then `update_scheduled_task` or `delete_scheduled_task`.

**Outside T3 Code**, offer a cron line instead, which runs with no agent turn at all:

```
0 9 * * 1 bash <absolute path to $SKILL>/scripts/sweep.sh >> /tmp/claude/task-estimator-backfill/sweep.log 2>&1
```

## Known gaps

- Work handed to a T3 child task (`delegate_task`) or another thread runs as its own session. It's mined as a separate chat, so the parent task's hours don't include it unless a shared branch or ticket stitches them together.
- The heuristics for naming repos without a git checkout assume `~/projects` or `~/Documents`. Set `CLAUDE_ESTIMATION_PROJECT_ROOTS` if checkouts have been deleted and live elsewhere.
