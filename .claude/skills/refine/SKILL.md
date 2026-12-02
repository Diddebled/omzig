---
name: refine
description: "Grade anything (a file, pasted text, something from this chat, or a thing still to be made) with a fresh subagent against a rubric, fix the weakest criteria, and repeat until the average score clears a threshold. Use for /refine <target> [threshold]."
disable-model-invocation: true
---

# Refine

A loop of rounds. Each round a fresh grader scores the artifact against a rubric, and a fixer subagent improves the weakest criteria. The loop is a ratchet: the best-scoring version is kept, and a round that scores lower is reverted.

## Start

Open a todolist with one entry per phase: Frame, Rounds, Hand back.

## Phase A: Frame

1. **Artifact.** Whatever the user pointed at, in any form. Subagents only see files, so give every artifact one:
   - **Files in the project:** refine them in place.
   - **Text** (pasted, from this conversation, or named like "the plan above"): write it to `/tmp/refine-<slug>/artifact.md`.
   - **A thing not made yet** ("a tagline for X", "a name for this module"): write a first version yourself to `/tmp/refine-<slug>/artifact.md`. That's round 0.
   - **Behavior** (a UI, an app flow, how a game feels): the artifact is the code, and the grader judges it by running or looking at it. Name the command or screenshot route the grader uses.

   Snapshot the artifact as round 0 into `/tmp/refine-<slug>/round-0/`.
2. **Brief.** The subagents start cold, so the objective has to reach them in writing. Read the conversation and the project around the artifact (`CLAUDE.md`, the issue or plan it serves, the code or docs it touches) and write `/tmp/refine-<slug>/brief.md`:
   - **Objective:** what the artifact is for, and what the user is ultimately trying to achieve with it.
   - **Audience:** who reads, uses, or runs it.
   - **Constraints:** length, tone, format, tech, house rules (`CLAUDE.md`, memory).
   - **Settled:** decisions the user already made in this conversation, which the fixer keeps and the grader doesn't mark down.
   - **Out of scope:** what the artifact deliberately leaves out.

   Every line comes from something you read. A section with nothing behind it says "none stated", not a guess.
3. **Rubric.** 3 to 6 criteria derived from the brief's objective: what success looks like for *this* artifact in *this* situation, not a generic quality list. Give every criterion anchors on a 1 to 10 scale: what a 4, a 7, and a 10 look like. Anchors keep fresh graders scoring on the same scale. Write the rubric to `/tmp/refine-<slug>/rubric.md`.
4. **Hard checks.** Anything pass/fail the artifact must keep passing (tests, typecheck, a build, `scripts/check.sh`). These are gates, not criteria: a version that fails one is never kept, whatever it scores.
5. **Threshold.** The average criterion score that ends the loop. Take it from the user's arguments; default 8.0. Max rounds defaults to 6.

State the objective, rubric, threshold, and hard checks to the user in one short message and proceed without waiting.

## Phase B: Rounds

Repeat until a stop condition holds.

1. **Grade.** Spawn a grader: `general-purpose`, `sonnet`, told not to edit files. Give it the brief, rubric, and artifact paths, nothing else: no earlier scores, no fixer notes, no history. It knows the objective but is blind to the loop, so it grades the artifact against what it's for, not against how far it has come. It returns, per criterion: the score, the evidence (a quote or line reference), and the single change that would raise that score most.
2. **Record.** Append a row to `/tmp/refine-<slug>/scores.tsv`: round, each criterion score, average, hard checks pass/fail.
3. **Ratchet.** If this version beats the best average so far and passes the hard checks, snapshot it to `round-<n>/` as the new best. Otherwise restore the best snapshot into place before fixing, so the next fix starts from the best version. Keep this round's grader findings either way.
4. **Stop?**
   - **Threshold:** the average clears the threshold. Confirm with a second grader on `opus`, same blind prompt. Average the two graders' averages; if that still clears the threshold, stop. If not, the first score was lucky: continue.
   - **Plateau:** two rounds in a row without beating the best average. Stop.
   - **Max rounds** reached. Stop.
5. **Fix.** Spawn a fixer: `general-purpose`, `sonnet`. Give it the brief, rubric, and artifact paths, the grader's findings, and the hard-check commands. It improves the lowest-scoring criteria first without undoing anything the brief marks settled, edits the artifact in place, runs the hard checks until they pass, and returns a short list of what it changed and why. The fixer never sees scores from earlier rounds, only this round's findings.

## Phase C: Hand back

The best version is in place (restore it if the last round lost). A file artifact stays where it is. A text artifact goes back where it came from: show it in full in the reply, or write it into the file it was taken from. Report:

- **Result:** why the loop stopped (threshold, plateau, or max rounds), the best average, and the confirming grader's average when there was one.
- **Scores:** the `scores.tsv` table, one row per round.
- **Changes:** each kept round's fixer list, one line per change.
- **Still below 7:** any criterion still under 7, with the last grader's evidence. On a plateau, this is where the remaining work is: often the rubric asks for something the artifact can't do without a design change, and that call belongs to the user.
