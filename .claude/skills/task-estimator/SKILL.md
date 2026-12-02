---
name: task-estimator
description: "Estimate how long a coding task will take from the user's own measured history (a ledger mined from past Claude Code sessions), not from intuition. Use when the user asks how long something will take, for an ETA or a size, or whether it fits in a day; when giving the time heads-up before a long task; and to set up, record into, or recalibrate the estimation ledger."
---

# Task Estimator

Intuition is the broken part: developers using AI measured 19% slower while believing they were 20% faster (METR 2025). So every number here comes from recorded actuals of similar past tasks, and every quote is logged so it can be scored later. `$SKILL` is this skill's folder. The ledger lives in `$LEDGER`, which is `$CLAUDE_ESTIMATION_DIR` or `~/.claude/estimation`, shared by every project on the machine.

| The user is doing this | Mode |
|---|---|
| The heads-up before a long task | **quick** |
| "How long will X take", ETA, sizing, "is this a day?" | **estimate** |
| "Set this up", no `$LEDGER/calibration.json` yet | **setup**: follow `references/setup.md` |
| "Record this task", or a task just shipped and was quoted earlier | **record** |
| "Recalibrate", "how good are your estimates" | **recalibrate** |

If there is no calibrated ledger, `quote.mjs` exits 3. Say so, offer setup, and give a prior-only estimate only if they want one now, labelled as a guess.

## Mode: quick

For the time heads-up before your own long task. Two commands, one line to the user.

1. `node $SKILL/scripts/quote.mjs --type <task_type> --repo <repo>`
2. Tell the user one line: "Similar tasks here took about <p50> (80% within <p80>), from n=<n>." Use the nearest neighbours if there are two or more, the class otherwise, and say which.
3. Log it with `log-estimate.mjs` (see step 6 of estimate). Logged heads-ups are what calibrate the estimator fastest.

## Mode: estimate

Do the steps in order. Each one stops a specific failure.

1. **Strip anchors first.** Before thinking about duration, set aside any deadline, story points, "should be quick", or the user's own guess. An irrelevant number moves estimates 4 to 5x even when you're told to ignore it. If the ask had one, say "noting you said ~X; the number below came from history and was computed before reading it".
2. **Readiness gate.** With no testable definition of done, or two live approaches that differ by more than one bucket, don't estimate. Recommend a timeboxed spike whose deliverable is the missing criterion or decision, then re-estimate. These are the tasks that overrun by more than 180%.
3. **Features.** Decide `task_type` (bugfix, feature, refactor, migration, infra, investigation, script: the work, not the ticket label), the repo, `novelty` (pattern-copy, adaptation, novel), how it's verified (`tests`, `typecheck-only`, `human-eyes`, `prod-only`), and spec clarity. Check for precedent instead of assuming it: `git log --oneline --grep='<domain word>' | head`. Precedent and verifiability carry the most signal. `prompts/estimate-features.md` has the full checklist if a feature is unclear.
4. **Quote the class.** `node $SKILL/scripts/quote.mjs --type <t> --repo <r> --novelty <n> --verify <v> --spec <s>`, plus `--slice` when the ask is one piece of a bigger task. It prints the nearest past tasks, the class and population quantiles with their sample gates, and the estimator's own scored bias. Follow its gates: below n=5 prior-only, 5 to 9 P50 only, 10 to 19 up to P80, 20+ up to P95. Report the spread across the neighbours, not just the centre. If it says the `task_type` label is unreliable, lean on the neighbours. If the estimator is TOO EARLY TO CALL, apply no bias correction; once it reports a bias over 5+ scored quotes, correct for it and say so.
5. **One bucket, with named evidence.** On the ladder 15m, 1h, 3h, 1d, 3d, 1w+, you may move the class result one bucket, only by naming specific evidence ("the same migration shipped twice this month, both under 2h"). "This feels simpler" buys nothing. Default to P80; quoting P50 needs a named mitigation (frozen spec, existing tests, no external dependency, precedent in this repo). Widen the band rather than narrow it when an agent does most of the work.
6. **Answer, then log, in the same turn.**
   - Lead with "80% of your similar tasks finished in at most X agent-hours, Y human rounds, Z calendar days (class, n, neighbours)", then the P50 line. Never a single number.
   - Say which regime it's likely in: *agent nails it* (precedent, tests verify, narrow blast radius) or *integration thrash* (verified by eye or in prod, no precedent, external surface). Give both with rough weights if both are live.
   - Name only the risk flags that apply: vague spec, eyes-only verification, wide blast radius, external waits, no precedent.
   - List external waits (approvals, someone else's deploy, a human decision) separately as calendar days, never as agent-hours. If done means merged by someone else, include review pickup.
   - Above the class P80, propose the split into pieces of one bucket or less. **In T3 Code**, when the pieces are independent, offer to run them as parallel threads in their own worktrees (`t3_thread_launch` with a `worktree` strategy): agent-hours still add up, but calendar days follow the longest piece plus merge and review.
   - Log what you told the user, never a widened version, and never edit a logged row afterwards:
     `node $SKILL/scripts/log-estimate.mjs --task <ticket, branch, or short slug> --type <t> --repo <r> --hours lo,p50,hi --rounds lo,p50,hi --days lo,p50,hi --neighbors <ids> --n <n> --gate <gate>`
   - End with one line: "logged as `<id>`; it scores itself when the task is recorded."

Rounds predict duration (r about 0.83); first-turn length and lines of code don't. Estimate how many rounds of "not quite, try again" a task needs, and let the hours follow. Never accept "that took me 20 minutes" as data; only mined actuals go in the ledger. Read `references/` only when the user challenges the method.

## Mode: record

The weekly sweep (set up in `references/setup.md`) records every session automatically, so run this only when the user asks, or to score a quote right after its task ships.

```bash
node $SKILL/scripts/record.mjs --latest --project <transcript dir, e.g. -Users-me-repo> --dry-run
```

Read the dry run, then rerun without `--dry-run`. Pass `--outcome abandoned|shipped-then-reverted` only if that happened, `--in-progress` if work continues, and `--estimate-id <id>` if it says no quote matched but one was logged. A commit or PR, including one linked with T3's `link_pull_request`, marks the task shipped by itself. Don't ask the user how long it took. Read its summary back, including what it couldn't measure.

## Mode: recalibrate

```bash
bash $SKILL/scripts/sweep.sh
```

It mines new sessions, classifies only new chats with Haiku (capped at 60 calls, set by `TASK_ESTIMATOR_MAX_CLASSIFY`), re-slices epics, recalibrates, and prints the estimator's score. From that score, report:
- **Coverage** against its binomial band. It should be about 80%; below means bands are too tight.
- **Bias** as the geometric mean ratio. Never average ratios linearly.
- **Quotes still awaiting actuals.** Each one is a task that finished without being recorded.
- Classes that crossed the 5, 10, or 20 gates.

## Running the scripts

- Never wait on a process with a `pgrep` or `ps | grep` loop; it matches itself and never exits. Run in the foreground, or wait on a PID.
- `record.mjs` takes a lock file and refuses immediately if another writer holds it. `--force-lock` only if that writer is gone.
- Scratch goes in `/tmp/claude/task-estimator*/`, never in a repo.
