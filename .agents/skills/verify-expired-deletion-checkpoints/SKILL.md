---
name: verify-expired-deletion-checkpoints
description: Verify cloud-missing deletion handling when changing the retention fixture, deletion audit, checkpoint identity or push filter.
---

# Cloud-missing deletions with established checkpoints

Rebuilding an empty remote also resets its replication history. The historical case needs an established, checkpointed pair with the same database identity and sequence. Use the existing memory-only fixture: synchronize three rounds, expire only the fully deleted fixture ID on the remote, and preserve the local deleted revision, unrelated live record, attachment and checkpoints. A zero-write regular replication is the positive control. The subsequent application audit and retry expose the fault.

From a disposable checkout of `71a6c51` (#131) with npm dependencies installed:

```bash
s=__tests__/sync-tombstone-retention.test.js
files=(public/js/sync-contract.js public/js/sync-manager.js)
git restore --source='71a6c51^' --worktree -- "${files[@]}"
npm test -- --runInBand "$s" -t 'legacy deletion stays|contracted expired deletion'
git restore --worktree -- "${files[@]}"
npm test -- --runInBand "$s"
```

Expect the legacy audit to require recovery and the contracted marker to be classified as pending on the historical implementation. Check the fixed remote remains missing the marker after the application's push and the local room is editable. This models observable absence in memory PouchDB; the hosted provider's retention clock is outside the fixture. The sync-recreation skill covers a later local edit joining an in-flight push.
