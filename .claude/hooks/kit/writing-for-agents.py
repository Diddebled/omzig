#!/usr/bin/env python3
"""PreToolUse hook: hold back the first agent prompt of a session until the
writing-for-agents skill is loaded.

Watches the tools whose input is a prompt another agent runs (subagents and
forks, delegated tasks, new or messaged T3 threads, scheduled tasks). Their
matcher lives in library/core/kit/module.md. Once the session's transcript
shows the skill was loaded, every call passes. Any error lets the call through.
"""
import json
import re
import sys

LOADED = re.compile(r'Base directory for this skill: [^\s"\\]*/writing-for-agents(?![\w-])')

REASON = (
    "This prompt is a document another agent will run. Load the "
    "`mattpocock-skills:writing-for-agents` skill, rewrite the prompt with it, "
    "then make this call again."
)


def main():
    try:
        event = json.load(sys.stdin)
        with open(event["transcript_path"], errors="replace") as f:
            if any(LOADED.search(line) for line in f):
                return
    except Exception:
        return
    json.dump({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": REASON,
    }}, sys.stdout)


main()
