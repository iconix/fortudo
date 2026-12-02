---
name: verify-overlap-repair-retry
description: Check partial activity repairs when changing preview application, row write order, or retry accounting.
---

# Interrupted activity repairs

Three planned changes provide an interruption before any commit and after one or two commits. Inject the failure at PouchDB's actual write of the selected activity. Reload and rebuild the preview. Compare stored revisions of the already repaired activities as well as the final end times. Rewriting a completed row can produce the correct times twice.

In a disposable checkout of `fc60b29` (#164) with npm dependencies installed:

```bash
p=public/js/activities/manager.js
s=__tests__/activity-overlap-repair-conflict.test.js
git restore --source='2cf9120^' --worktree -- "$p"
npm test -- --runInBand "$s" -t 'retry after interruption'
git restore --worktree -- "$p"
npm test -- --runInBand "$s" -t 'retry after interruption'
```

The old implementation throws the injected error in all three cases before returning the committed IDs. The fixed run passes all three. When individual puts become batched, verify that the injection still produces a real *partial* commit. Run against the candidate's write path and inspect its stored revisions.
