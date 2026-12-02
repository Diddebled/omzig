---
name: borrow-skill
description: "Read a skill this project lacks straight from the Kit library and follow it for the current task, without installing it. Check Kit before working without a skill: whenever a task involves a framework, engine, service, or workflow no installed skill covers, or an installed skill points at one missing from .claude/skills/. Borrow without asking first."
---

# Borrow Skill

A project installs only its setup's modules, but Kit's library holds every module. A borrowed skill is read from Kit and followed for this task only. Installing it for good is the user's call, through Kit's scripts, which track it in `.claude/kit.json`.

## Find Kit

Kit's path is the `kit` field in `.claude/kit.json`. If that's missing or the folder isn't there, resolve `~/.claude/skills/borrow-skill` to its real path: `link-global.sh` links it into `<kit>/library/core/kit/skills/`. If neither works, tell the user Kit wasn't found (running Kit's `scripts/update-skills.sh <project> --apply` records the path) and carry on without a borrowed skill.

## Find the skill

`<kit>/guide/skills.md` is the catalog: one table row per skill, under a `## <module>` heading. Grep it for the task's leading words (the framework, tool, or API) and read the matching rows. Borrow a skill only when its description covers the task in front of you; an adjacent skill costs context and earns nothing. If none matches, stop here.

The skill lives at `<kit>/library/<module>/skills/<name>/SKILL.md`.

## Borrow it

1. Say in one line which skill you're borrowing and from which module, then read its `SKILL.md`. Borrowing is part of the task, so go ahead without asking. Reading outside the project can raise a permission prompt; that's the user's say. If they decline, carry on without it.
2. Follow it as if it were installed. Resolve its relative links and scripts against its folder in Kit, and read a path like `.claude/skills/<name>/...` as `<kit>/library/<module>/skills/<name>/...`. Run its scripts with the project as the working directory.
3. When it points at another skill the project lacks and the task needs that one too, borrow it the same way.
4. Treat Kit as read-only, and leave the project's `.claude/skills/` as it was.

## Report

End the final message with the borrowed skills and the commands that install them, one per module:

```bash
<kit>/scripts/kit-add.sh <project> <module> --only <name>,<name>
```
