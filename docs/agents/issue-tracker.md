# Issue tracker: issues.md

Issues for this repo live as sections in a single file, `issues.md`, at the repo root, not the skills' usual `.scratch/<feature-slug>/issues/<NN>-<slug>.md` per-ticket-file default. If a skill's own instructions say "one file per ticket, never a single combined file," that's describing its built-in default; this file overrides it for this repo. Follow the conventions below instead.

`issues.md` is gitignored. Issues stay on this machine and never reach the remote, so don't reference issue numbers in commit messages or PR bodies.

## Conventions

- Every issue is a `## <NN>: <Title>` heading in `issues.md`, numbered from `01` in the order created (dependency order when tickets come from `/to-tickets`: blockers first).
- Each heading is immediately followed by a small metadata block:

  ```
  **Status:** needs-triage | needs-info | ready-for-agent | ready-for-human | wontfix
  **Category:** bug | enhancement
  **Blocked by:** None | <NN>, <NN>
  ```

- The `Status:` line carries the canonical triage roles directly, so there's no separate label system to map.
- Body: what to build or what's broken, from the user's perspective, not a layer-by-layer implementation list.
- Comments and triage notes append under a `### Comments` sub-heading at the bottom of the issue's section, oldest first.
- Closed issues (`wontfix` or done) stay in `issues.md`. It's the full history, not a scratch pad. Don't delete sections; update `Status:` instead.

## When a skill says "publish to the issue tracker"

Append a new `## <NN>: <Title>` section to the end of `issues.md`, numbered one past the highest existing number.

## When a skill says "fetch the relevant ticket"

Find the section in `issues.md` whose heading number or title matches. The user will normally pass the number or a description directly.

## Wayfinding operations

Used by `/wayfinder`. Same single-file convention, same file:

- **Map**: a `## Map: <effort>` section holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: a normal `## <NN>: <Title>` section in `issues.md`, with a `Type:` line (`research` / `prototype` / `grilling` / `task`) and a `Status:` line (`claimed` / `resolved`) alongside the usual metadata block.
- **Blocking**: the `Blocked by:` line. A ticket is unblocked once every issue it lists is `resolved`.
- **Frontier**: scan `issues.md` for sections that are open, unblocked, and unclaimed; lowest number wins.
- **Claim**: set `Status: claimed` and save before starting work.
- **Resolve**: append the answer under a `#### Answer` sub-heading, set `Status: resolved`, then append a short pointer (gist + section link) to the relevant map section's Decisions-so-far.

## Pull requests as a triage surface

**PRs as a request surface: no.** Issues don't live on GitHub here, so `/triage` only ever sees issues in `issues.md`, never PRs.
