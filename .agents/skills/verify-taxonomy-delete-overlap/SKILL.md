---
name: verify-taxonomy-delete-overlap
description: Check overlapping deletes and interrupted writes when changing taxonomy deletion, its shared config write queue, or the PouchDB fixture.
---

# Overlapping taxonomy deletes

Group and category arrays share one revision on disk. A fixture that awaits delete A before starting B makes even the old code look safe. Start both calls, collect both settlements, capture memory, reload, and compare every record including identities. Exercise the same record, distinct records in both orders, mixed group/category pairs, and the parent-with-children guard. Reject one write separately and let the other complete.

Use a disposable checkout of `ef4c2f3` (#175) with npm dependencies installed. Hold the eleven assertions fixed:

```bash
p=public/js/taxonomy
s=__tests__/taxonomy-mutations.test.js
pattern='overlapping taxonomy deletes|a failed category delete'
git restore --source=744774e --worktree -- "$p"
npm test -- --runInBand "$s" -t "$pattern"
git restore --worktree -- "$p"
npm test -- --runInBand "$s" -t "$pattern"
```

The earlier fix passes four, including repeated deletes of the same record. Six distinct-target orders and the interrupted write fail: a second deletion can conflict, or a later write can persist an earlier rejected deletion. All eleven pass with the queue. If a candidate passes on the old implementation too, check whether its fixture serialized the calls or only inspected memory. The bound is one client and one loaded room.
