# Coding standards

Read during review, not implementation. The `code-review` and `interrogate` reviewers check diffs against this file.

Project conventions live here, not in `CLAUDE.md`: visual style, UI copy, naming, cross-file consistency, "matches the surrounding style". `CLAUDE.md` loads into every session, so it keeps only what an agent needs to act (commands, where things live, how to work). Anything a reviewer can check after the fact belongs here instead.

Only judgement calls belong here. A rule a linter, type checker, or CI job could enforce goes into that tool instead (see the `principle-encode-lessons-in-structure` skill). Link to docs rather than inlining them once this file passes a few hundred lines.

## Rules

<!-- Add a rule the first time a reviewer should have caught something and didn't, or when you'd otherwise write a convention into CLAUDE.md. Examples: "No all-caps headings or labels." "Colors come from the tokens in styles.css; no raw hex values." -->

- Center a logo or icon next to text visually, not mathematically. Line up the mark's visual center (where its weight sits, not its bounding box) with the text's optical middle (between the x-height and cap height, ignoring descenders), and balance the spacing by eye. Lopsided shapes such as stars, triangles, and play icons usually need nudging off their geometric center.
