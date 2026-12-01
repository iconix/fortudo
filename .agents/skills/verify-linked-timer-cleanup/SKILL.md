---
name: verify-linked-timer-cleanup
description: Verify source-task cleanup across reload when changing timer stop ordering, linked backlog deletion, or the browser fault injector.
---

# Recovery of a stopped timer's source task

A saved activity can be correct while the user has lost the Stop button needed to finish deleting the source task. Start a timer from a backlog task in Chromium. Hold the actual tombstone write first for the task and then, in a separate run, for the running timer. Both single and bulk writes are used by storage paths. Observe the injection firing before reload. Record the saved activity ID and end time; after reload retry through the visible control and compare the same activity plus the source task's absence.

In a disposable checkout of `4681a64` (#157), with the locked Python dependencies and Chromium installed, keep the UI test and fixture fixed:

```bash
s=tests/e2e/test_timer_source_retry.py
git restore --source=7a9a7c7 --worktree -- public/js
uv run --locked pytest "$s" -q
git restore --worktree -- public/js
uv run --locked pytest "$s" -q
```

On main the first cut leaves no visible retry control; at the second cut the source task is still present. Both cases pass on #157. If cleanup moves to another document or batch shape, retarget the held request before drawing conclusions. The timer-stop model in #144 covers the activity identity across retries; this replay also checks the user's cleanup path on one device.
