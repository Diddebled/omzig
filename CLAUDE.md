# omzig

A local study app: drop in material (PDFs, notes, web pages) and get AI-generated quizzes with spaced repetition, XP, streaks and lives, plus Kahoot-style multiplayer over LAN.

## Commands

<!-- The commands an agent needs and can't guess. Delete this comment once filled in. -->

- Install: `{{INSTALL_COMMAND}}`
- Dev: `{{DEV_COMMAND}}`
- Test: `{{TEST_COMMAND}}`
- Check (lint + typecheck): `{{CHECK_COMMAND}}`

## Node tooling: nub

Use [`nub`](https://github.com/nubjs/nub) and `nubx` for all Node tooling, never `npm`, `npx`, `pnpm`, `yarn`, `tsx`, `ts-node`, `nodemon`, or `nvm`. It's installed on this machine and runs on stock Node. In a repo that already has another lockfile, nub mirrors that package manager's lockfile, so there's nothing to migrate.

| Task | Use | Not |
|---|---|---|
| Install dependencies | `nub install` (`nub ci` for a frozen lockfile) | `npm install`, `pnpm install` |
| Add or remove a dependency | `nub add <pkg>` / `nub remove <pkg>` (same flags as pnpm: `-D`, `-F <workspace>`) | `npm install <pkg>` |
| Run a package.json script | `nub run <script>` | `npm run <script>` |
| Run a script in one workspace | `nub run --workspace <name> <script>` (the flag goes **before** the script) | `npm run -w` |
| Run a TS/JS file | `nub file.ts` | `node`, `tsx`, `ts-node` |
| Run a CLI binary | `nubx <bin>` | `npx <bin>` |
| Watch mode | `nub watch <file>` | `nodemon`, `node --watch` |
| Node version | `nub node` | `nvm`, `fnm`, `volta` |

## Working here

- Before a big decision (a new feature, architecture, data model, library or stack choice, anything expensive to undo), run the `mattpocock-skills:grilling` skill (what `/mattpocock-skills:grill-me` runs) until you and the user agree on the plan. Skip it if told to. When the user is away and can't answer, follow the `autonomous-building` skill instead. Use `/mattpocock-skills:grill-with-docs` when the terms and decisions should be written down. Ask at most 8 questions per round, each with your recommended answer, so the user can accept a round with "ga" (go ahead). The cap is per round, not a total: keep running rounds until every branch of the plan is settled.
- Track a big task (three or more verifiable units, or a `/goal`) on the issue tracker with the `track-big-tasks` skill.
- Build features and fix bugs test-first with the `mattpocock-skills:tdd` skill. Skip it for tiny tweaks, and for how UI looks, which the user judges by eye.
- Before calling a task done, prove it works against the real artifact (`principle-prove-it-works`). For an app, that means relaunching or reloading the real thing (desktop app, Electron window, dev server page) after the change and taking a screenshot. Passing tests or a clean build isn't enough.
- Run dev servers and other long-running processes in a named tmux session (`tmux new -d -s dev '<dev command>'`), not as background shell commands, which get killed at their time limit. Reuse the session if it's already running.
- Look up anything outside the repo before relying on it (tool docs and flags, install paths, file formats, API behavior, real-world references). Search the web or read the docs instead of guessing. If a page won't fetch (403, CAPTCHA, JavaScript-only), open it with the `agent-browser` skill, borrowed from Kit if it isn't installed.
- Before a task that will take more than a few minutes (big downloads, builds, long test runs, a `/goal`), say so first with a time estimate from the `task-estimator` skill's quick mode.
- Write PR bodies with the `pr` skill.
- Write every prompt another agent will run (a subagent or fork, a delegated task, a new thread's message, a scheduled task, a handoff note) with the `mattpocock-skills:writing-for-agents` skill.
- Keep PRs small: one concern each, under about 400 changed lines, not counting lockfiles and generated files. Plan the split before writing code (`principle-sequence-verifiable-units`), and if a PR grows past the limit, split it before opening it. If it really can't be split, say why in the PR body.
- Project conventions (visual style, UI copy, naming, "matches the surrounding style") go in `CODING_STANDARDS.md`, not here. Reviewers enforce it; implementers don't need to read it.
- Read a file before overwriting or rewriting it, and keep what's there unless told to remove it. This includes `CLAUDE.md`, `ROADMAP.md`, and issue files, which often hold far more than you expect.
- Never write em dashes (U+2014) anywhere: code, comments, docs, UI copy, commit messages, PR bodies. Use a comma, colon, period, or parentheses.
- Never use the `fable` model, including for subagents and skills that suggest it. Use `opus` or `sonnet`.
- Default subagents to `sonnet` (Sonnet 5.5). Use `opus` only as the second model when a skill wants different models to cross-check each other.
- Don't use the AskUserQuestion tool. Put choices in a normal message as a numbered list with your recommendation, so they can be answered by typing or dictating.

## Agent skills

### Issue tracker

A single gitignored `issues.md` at the repo root. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `CONTEXT.md` and `docs/adr/` at the repo root, created when the first term or decision is settled. See `docs/agents/domain.md`.

## Modules

<!-- kit:modules start: managed by Kit's scripts. Change a module's snippet in Kit, not here. -->
- For UI work, follow the `impeccable` skill, and run `/impeccable critique` on a changed surface before showing it to the user. The project's existing look and the user's brief win over the skill's push to be bold.
- Verify desktop and Electron apps, and anything the built-in preview can't reach, with the `agent-browser` skill: relaunch the app, attach, and screenshot.
- Time estimates ("how long will X take", and the heads-up before a long task) come from the `task-estimator` skill, never from intuition.
<!-- kit:modules end -->
