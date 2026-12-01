# Offline client migration safety

## What happened

The July 2026 taxonomy rollout had to account for browsers that could reconnect with both an old application and unsynchronized local edits. The July 21 inventory found 11 Fortudo-named databases: four preview databases and seven nonempty, non-preview rooms with legacy schema 3.5. None of those seven carried taxonomy identity version 1. That inventory scoped the investigation; the guarded operation applied to `fortudo-dat-411` alone.

The operation runbook records completion on July 23 after a compatible client release, disposable proof, native quarantine capture, validator installation, revision-bound migration and post-migration checks. It records the quarantine retention decision and the remaining known-device exercise. Use the runbook for the operation's status and authorization boundaries. [dat-411 operation runbook](../migrations/taxonomy_identity_v1/dat-411-operation-runbook.md)

## Why a successful sync could still lose identity

A release updates each browser on its own schedule. A dormant browser can bring back a pending legacy branch. It can also pull a migrated taxonomy, edit a label and write a descendant that drops fields its serializer never understood. Both formats use schema 3.5. In the second case a single winning revision can lose identity fields even if there is no conflict to resolve.

The singleton taxonomy makes that failure room-wide: one settings edit serializes the groups and categories together. Migration verification therefore needed to check stable identities, labels and application invariants as well as the revision graph. An empty list of conflicts alone could not establish success.

## Safeguards in the repository

- **Read and write compatibility.** The taxonomy store captures unfamiliar fields on load and merges them into subsequent writes. The server contract validates new writes where installed. Guided recovery separately checks whether historical records can be read. [Taxonomy store](../../public/js/taxonomy/taxonomy-store.js) · [Writer contract](../../public/js/contracts/remote-contract-v1.js) · [Recovery incident](DAT-411-RECOVERY-REVIEW.md)
- **Reconnection.** The sync manager checks compatibility and local divergence before an ordinary push, then pulls remote changes. A missing validator is an explicitly allowed compatibility state. A successful connection in that state does not establish server-side fencing. [Sync manager](../../public/js/sync-manager.js) · [Sync and safety states](../reference/SYNC-STATES.md)
- **Migration tooling.** The read-only planner can inspect an explicitly named room. The versioned operation has a fixed target and guarded mutation modes. Native replication supplies the quarantine copy; content-state fingerprints and security checks guard the cutover. The retired tooling used equality of an opaque Cloudant update sequence, which could change while the application leaves stayed identical. [Toolkit boundaries](../operations/CLOUDANT-MIGRATION-TOOLKIT.md)

A client preflight can protect clients that implement it. An older client can only be constrained at a boundary it must use, such as the remote writer contract. A device inventory may help coordinate a rollout, but a quiet room cannot prove all offline writers have upgraded. Room identity and access policy have their own [risk record](ROOM-IDENTITY-AND-ACCESS-RISK.md).

## Appendix A: DDIA learning guide

This incident is a compact case study in the ideas developed by Martin Kleppmann and Chris Riccomini in _Designing Data-Intensive Applications_ (DDIA), especially the second edition's treatment of schema evolution, sync engines, local-first software, and conflicting writes.

The central lesson is:

> A schema migration is not merely a database transformation. It is a protocol upgrade involving every process that can still write the data.

### Fortudo-to-DDIA map

| Fortudo observation                                             | DDIA concept                                                         | Second-edition reading                                                         |
| --------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Old and new application versions coexist                        | Forward and backward compatibility; rolling upgrades                 | Chapter 5, “Encoding and Evolution”                                            |
| An old client drops fields it does not understand               | Dataflow through databases; older code handling newer data           | Chapter 5, “Dataflow Through Databases”                                        |
| Every browser owns a writable local replica                     | Sync engines and local-first software                                | Chapter 6, “Replication”                                                       |
| Offline devices create divergent revision branches              | Multi-leader behavior, conflicting writes, and concurrency detection | Chapter 6, “Dealing with Conflicting Writes” and “Detecting Concurrent Writes” |
| Cloudant selects one revision leaf as winner                    | Storage convergence versus application-level correctness             | Chapter 6                                                                      |
| Revision compare-and-set gates prevent overwrites               | Compare-and-set, lost-update prevention, and transaction boundaries  | Chapter 8, “Transactions”                                                      |
| A dormant device cannot be distinguished from a retired device  | Partial failure and the limits of distributed knowledge              | Chapter 9, “The Trouble with Distributed Systems”                              |
| Reload, quiesce, migrate, and verify is an operational protocol | Reliability, evolvability, and operability                           | Chapter 2, “Defining Nonfunctional Requirements”                               |

The second edition is particularly relevant because Chapter 6 explicitly includes “Sync Engines and Local-First Software.”

Primary chapter references:

- [Chapter 5: Encoding and Evolution](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/ch05.html)
- [Chapter 6: Replication](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/ch06.html)
- [Chapter 8: Transactions](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/ch08.html)
- [Second-edition contents, including Chapter 9](https://www.oreilly.com/library/view/designing-data-intensive-applications/9781098119058/ix01.html)

### Three dimensions of compatibility

Compatibility is often reduced to two questions:

1. Can new code read old data?
2. Can old code read new data?

Fortudo exposes a third requirement:

3. Can old code read, modify, and write new data back without destroying fields it does not understand?

The legacy taxonomy client could read schema 3.5 documents containing additional identity fields. Its normalization layer then discarded those fields. A later taxonomy save reconstructed the singleton configuration without them.

The client was superficially forward-compatible for reading, but it was not **round-trip compatible** for writing. This is the concrete Fortudo version of DDIA's warning that older code may read data produced by newer code and then write it back through the database.

Forward-compatible persistence requires one of the following:

- preserve fields the writer does not own or understand;
- patch only the fields owned by the operation;
- use an encoding and library that safely retain unknown fields;
- reject writes from clients whose writer contract is obsolete.

### A PWA as an unbounded rolling deployment

In a conventional server rollout, old and new versions might coexist for minutes. In a PWA, they can coexist for months:

- application code is cached on independently controlled devices;
- a device may remain offline indefinitely;
- deploying new assets does not prove that the device installed or activated them;
- the device retains both an old runtime and an old revision tree;
- it can reconnect long after the migration window closes.

Fortudo therefore has an effectively unbounded rolling deployment. Service-worker activation and dormant-client behavior are part of the data protocol, not only frontend delivery concerns.

This explains why observing that the new release is live is insufficient. The migration must either prove that every possible writer is compatible or enforce compatibility at the write boundary.

### Replication convergence is not invariant preservation

CouchDB and PouchDB can replicate every revision successfully and still leave the application in an invalid state. For example:

- both migrated and legacy branches may exist in the revision tree;
- Cloudant may deterministically choose a winner;
- every active client may eventually observe that same winner;
- the winner may nevertheless lack required identity fields;
- even a correct winner still leaves a conflict leaf that violates the migration's postconditions.

This is an important DDIA distinction: **replica convergence does not imply application correctness**. Correctness depends on application invariants and on where those invariants are enforced.

### Reading path

For the second edition, use this order:

1. Chapter 5, especially “Modes of Dataflow” and “Dataflow Through Databases.”
2. Chapter 6, especially “Sync Engines and Local-First Software,” “Dealing with Conflicting Writes,” and “Detecting Concurrent Writes.”
3. Chapter 9 for partial failures and what one process can know about another.
4. Chapter 8's treatment of lost updates and transaction boundaries.
5. Chapter 2's evolvability and operability sections as the architectural frame.

For the first edition, the closest sequence is:

1. Chapter 4, “Encoding and Evolution.”
2. Chapter 5, “Replication.”
3. Chapter 8, “The Trouble with Distributed Systems.”
4. Chapter 7, “Transactions.”
5. Chapter 1's reliability, maintainability, and evolvability discussion.

A useful companion is Kleppmann and collaborators' [Local-First Software essay](https://www.inkandswitch.com/essay/local-first/). DDIA supplies the distributed-systems model; the essay applies many of the ideas directly to independently writable client replicas.

### Revision-tracing exercise

Model Fortudo as three nodes:

```text
Old browser A ──┐
                ├── Cloudant
New browser B ──┘
```

Start with one taxonomy document:

```text
N       original shared revision
N+1     migration branch containing identity fields
N+1′    offline old-client edit without identity fields
```

Work through these stages:

1. Both browsers synchronize revision `N`.
2. Browser A goes offline.
3. The compatibility release is activated on browser B.
4. Migration writes `N+1` to Cloudant.
5. Old browser A edits its local `N`, producing `N+1′`.
6. Browser A reconnects and pushes before pulling.
7. Cloudant receives both leaves and selects a winner.
8. Browser B pulls the resulting revision tree.

At every stage, answer:

- What has each node observed?
- Which revision is each node's write based on?
- Are two writes causally related or concurrent?
- Which fields does each application version understand?
- Which fields survive a read-modify-write round trip?
- What rule selects the database winner?
- Does the selected winner satisfy the application invariants?
- What conflicts remain even if the correct branch wins?
- Where is the minimum supported writer version enforced?
- What recovery path preserves browser A's unsynchronized work?

Then repeat the exercise with browser A making no explicit edit, but performing an automatic task rollover or stale-timer write during startup.

### Design deduction

The exercise leads to a stronger migration protocol:

1. Deploy readers and writers that safely handle both formats.
2. Preserve unknown fields during mixed-version operation.
3. Establish a minimum supported writer contract.
4. Check that contract before a client pushes.
5. Enforce it at a trusted write boundary so pre-protocol clients fail closed.
6. Preserve rejected local work for controlled recovery.
7. Migrate under revision, verified native-quarantine, and quiescence gates.
8. Verify application invariants, not only replication success.

DDIA supplies the conceptual tools for deriving this protocol, but it is not a PWA migration
runbook. Service-worker activation, Cloudant permissions, quarantine verification, and the exact
recovery UX remain application-specific engineering work.
