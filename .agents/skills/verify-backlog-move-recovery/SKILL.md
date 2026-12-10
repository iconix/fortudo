---
name: verify-backlog-move-recovery
description: Check contention when the backlog move API, order persistence, or recovery lock changes.
---

# Backlog moves during persistence and recovery

A permutation check can pass all 72 final positions while an overlapping move is accepted during an unfinished save. Hold the first write open. Try moving a different card both during the write and during a pending recovery read. The second call must report `unavailable`. After success, reload or rollback it must become available, with the expected order on reopen.

For the historical control, start a disposable checkout at `be7cbff` (#163) with npm dependencies installed. The earlier sequence API wrote task fields. Use its matching harness; a missing `replaceTasks` is a harness error.

```bash
s=__tests__/unscheduled-sequence.test.js
p=public/js/tasks/unscheduled-sequence.js
git restore --source=27a0d46 --worktree -- "$s"
git restore --source='27a0d46^' --worktree -- "$p"
npm test -- --runInBand "$s" -t 'serializes accepted moves until persistence settles'
git restore --source=27a0d46 --worktree -- "$p"
npm test -- --runInBand "$s" -t 'serializes accepted moves until persistence settles'
git restore --worktree -- "$s" "$p"
npm test -- --runInBand "$s" -t 'a second move waits'
```

The old second call returned success, then the same assertion passed at `27a0d46`. On the candidate, exercise all three settlement paths using the current sequence API. If the repository interface changes, move the deferred write and read to its actual persistence boundaries. This fixture covers a single sequence instance.
