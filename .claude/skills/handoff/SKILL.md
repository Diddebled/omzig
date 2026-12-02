---
name: handoff
description: "Continue the current work in a fresh T3 thread that starts on its own, carrying only a short handoff note, so the long context stays behind. Use for /handoff, when the user asks to continue in a new thread, or between units of a long run once this thread has been compacted."
argument-hint: "What will the next thread focus on?"
---

# Handoff

Every request re-reads the whole conversation, so a long thread pays for its history on every step. A handoff ends this thread and starts a new one with only what the next agent needs. Adapted from Matt Pocock's `handoff` skill (MIT).

If the user passed arguments, they say what the next thread focuses on. Tailor the note to that.

## 1. Reach a clean point

Finish or back out of the step in progress, so the new thread starts from a known state:

- Commit verified work. Leave uncommitted changes only when they're deliberately half-done, and name them in the note.
- Stop background processes this thread started (watchers, dev servers, polling loops) and list them in the note, so the next thread restarts the ones it needs. Two agents acting on the same watcher's output would duplicate work.
- Write anything the tracker should hold (a sub-issue update, the main issue's Plan) to the tracker now, rather than into the note.

## 2. Write the note

Load `mattpocock-skills:writing-for-agents` first. The note is the new thread's first message, and its only context.

- **Goal**: the task in a sentence or two, and what done looks like.
- **State**: what's finished and how it was verified, what's in progress, and what's next, in order.
- **Pointers**: link the specs, plans, issues, PRs, commits and files that already hold the details instead of restating them. Add this thread's id with a line saying the next agent can read it with `t3_thread_read` if a detail is missing.
- **Decisions**: settled choices the next agent must not reopen, each with its reason.
- **Restart**: the background processes from step 1, and any commands the next agent should run first.
- **Suggested skills**: the skills the next agent should load, by name. For a run that is still autonomous, put `autonomous-building` first so the new thread keeps answering its own questions.

Redact secrets and personal details, since the note becomes a prompt.

## 3. Launch the new thread

When `t3_thread_launch` is available:

1. Call `t3_worktree_status`. If `attached` is true, use `workspaceStrategy: {type: "existing_worktree", worktreePath, branch}` with the values it returned. Otherwise use `{type: "root"}`. Either way the new thread works in this same checkout, so uncommitted work carries over.
2. Call `t3_thread_launch` with a descriptive `title`, the note as `message`, and that `workspaceStrategy`. Leave out `projectId`, `modelSelection` and the modes so they're inherited. Keep the returned `threadId`.
3. Call `t3_thread_read` on it once to confirm it was accepted. If the call failed or its response was lost, check `t3_thread_list` before retrying, because `t3_thread_launch` has no retry key and a retry can create a duplicate thread.

Done means the new thread is accepted and this thread has nothing left running.

## 4. Stop

Make your final message short: the new thread's title and id, and one line on what it picks up. Then end your turn and take no further actions, because the new thread now owns the checkout.

## Without T3

When the T3 tools aren't available, save the note to the OS temp directory (`$TMPDIR`, else `/tmp`), outside the workspace, and tell the user its path so they can paste it into a new session.
