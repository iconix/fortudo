---
name: verify-reschedule-approval
description: Replay stale approvals and wrong-day saves when changing scheduling previews, conflict dialogs, or confirmation writes.
---

# Verify reschedule approvals

Run the approval browser tests from the candidate checkout with the repository's locked dependencies. Playwright starts the local app server. The tests use the production handlers and local PouchDB.

```sh
uv run --locked pytest tests/e2e/test_reschedule_approval.py tests/e2e/test_reschedule_approval_lifetime.py -q
```

For a historical replay, create a disposable worktree at the affected commit. Copy only the named test file from the candidate into the same relative path in that worktree. Run the selected command from each worktree. Keep the production code and browser assets at their respective revisions.

| Affected revision | Test to run with `uv run --locked pytest` | What to observe |
|---|---|---|
| `696e457` | `tests/e2e/test_reschedule_approval.py -q` | Replacing a conflict before submission moves the replacement without showing the confirmation. On the fixed path, cancelling keeps the replacement at its original start. |
| `71464b3` | `tests/e2e/test_reschedule_approval_lifetime.py -k "not reviewed_instant and not locked_replacement" -q` | Check the deleted target and replaced conflict after OK, the conflict that becomes eligible when its editor closes, and the unchanged inline preview. Inspect both manager state and persisted tasks. |
| `9efa314` | `tests/e2e/test_reschedule_approval_lifetime.py -k reviewed_instant -q` | The overnight lock saves July 7 at 00:15 instead of July 8 in both backlog and add flows. An unlocked July 7 23:45 proposal confirmed past midnight saves July 8 at 23:45. Compare complete start and end timestamps. |
| `ce6c24d` | `tests/e2e/test_reschedule_approval_lifetime.py -k locked_replacement -q` | Replacing the previewed conflict with a lock silently moves Pickup from 10:30 to 10:45. On the candidate, Cancel preserves its PouchDB revision and OK applies the displayed move. |

The midnight tests also assert the new cross-day dialog label. To reach the historical write on the lock cases, use the same temporary test copy on both heads and shorten only its expected dialog substring from `00:15 on 2026-07-08` to `00:15`. Preserve the timestamp assertions. Then run the unmodified tests on the candidate to verify the label too.

The midnight cases use a fixed UTC browser clock. These replays cover local storage and manager refreshes in one browser context. Cloud replication and daylight-saving transitions need separate evidence.
