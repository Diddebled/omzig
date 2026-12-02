---
name: agent-browser
description: Drive a real browser or Electron app from the shell to verify a change, take screenshots, and run exploratory QA. Use when proving a web or desktop app works after a change, when the built-in preview can't reach the app (Electron windows, apps behind a login, the user's default browser), or when the user says test it, run through it, bug hunt, or dogfood.
allowed-tools: Bash(agent-browser:*)
metadata:
  credits:
    skill: agent-browser
    author: Vercel Labs
    url: "https://github.com/vercel-labs/agent-browser/blob/main/skills/agent-browser/SKILL.md"
---

# agent-browser

A CLI that drives Chrome, Chromium, or any Electron app over the Chrome DevTools Protocol. It reads pages as accessibility-tree snapshots with short `@eN` element refs and takes real screenshots.

## Install (once per machine)

```bash
command -v agent-browser || nub add -g agent-browser
agent-browser install   # downloads Chrome for Testing; warn the user first, it's a large download
```

## Load only the sections you need

This file is a stub. The usage guide ships with the CLI so it always matches the installed version. Load the section for the job before running commands:

| Job | Command |
|---|---|
| Any web page: navigate, click, fill, snapshot, screenshot | `agent-browser skills get core` |
| An Electron or other desktop app (launch with a debug port, then attach) | `agent-browser skills get electron` |
| Exploratory testing, QA passes, bug hunts | `agent-browser skills get dogfood` |

Add `--full` to `core` only when you need the complete command reference.

Skip the other sections (`slack`, `derive-client`, `webmcp-gen`, `vercel-sandbox`, `protected-vercel-deployments`, `agentcore`). They don't apply to these projects.

## How to use it here

- Plain web pages with a dev server: the built-in preview is fine. Use agent-browser when you need a real Chrome, a logged-in profile, or anything the preview can't reach.
- Electron and desktop apps: always use agent-browser. Relaunch the app with its remote debugging port, attach, then screenshot. Never report a desktop-app change as working from tests alone.
- Save each screenshot under a new file name so image viewers don't show a cached copy.
