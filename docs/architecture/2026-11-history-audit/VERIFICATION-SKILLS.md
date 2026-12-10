# When a passing regression test needs a historical replay

The audit keeps a verification skill when a change to the clock, fixture, persistence boundary or observation point can make an ordinary passing run misleading **and** there is a repeatable comparison that exposes the difference. The skill tells a contributor when to repeat the comparison and what a genuine historical failure looks like. CI still owns the executable assertion.

| | Regression test | Verification skill |
|---|---|---|
| Question it answers | “Would CI catch this behavior changing?” | “If I change this subsystem, how do I know the check still exercises the original failure?” |
| What belongs there | Executable setup, actions, and assertions about observable outcomes. | The trigger for replaying it, the historical revision, the command, the expected failure, and the limits of what the replay proves. |
| When it earns its keep | The failure can be reproduced and the expected outcome is clear. | A normal green test run leaves an important question open, and answering it requires steps a contributor is unlikely to infer. |

The inventory is the [evidence register](EVIDENCE.md), its [source index](README.md), and the subsequent scheduling, startup and taxonomy follow-ups. The four existing skills live on their owning PRs. The seven new skills below live in this audit PR. Most model files live on sibling PRs. Fetch the owning PR before creating the disposable worktree at the revision named in the skill (for example, `git fetch origin refs/pull/164/head`). Use the candidate's own build for its final run. A check on a sibling PR protects a release once that check is integrated and collected there.

## Existing skills

| Keep | What a passing run can conceal | Historical evidence |
| --- | --- | --- |
| [Checkpoint acknowledgement (#141)](https://github.com/iconix/fortudo/blob/5d69c78/.agents/skills/verify-checkpoint-outcomes/SKILL.md) | A mock that treats an ambiguous PUT as an explicit rejection can erase the distinction between a committed write and a retry. Observe the exact stored body, confirmation reads and number of writes. | Restoring transport from `79855f8` failed both selected checkpoint shapes after one rejected write and one rejected read. Restored transport passed 114 suite tests, including the 80 modeled traces. |
| [Sync recreation (#138)](https://github.com/iconix/fortudo/blob/840cce0/.agents/skills/verify-sync-recreation/SKILL.md) | Two successful syncs can miss a debounce joining the push that already selected the old deletion filter. Hold the push at selection and inspect the remote revision. | Restoring the manager from `693b424` left the recreated task absent and unsynced. Restoring #138 passed all four schedules, including failed follow-up transport. |
| [Timer stop (#144)](https://github.com/iconix/fortudo/blob/f3cbeb5/.agents/skills/verify-timer-stop/SKILL.md) | A second call in the same process can reuse memory after the first durable write. Cut the real write, optionally reload, then retry with a later clock and compare identity and end time. | The manager from `ca904ca` saved two activities during overlapping stops. Restoring #144 passed all 15. The separate #175 replay reproduced six interrupted-write failures before applying #144. The linked-task cleanup below has an additional user-visible retry path. |
| [Migration preflight (#151)](https://github.com/iconix/fortudo/blob/f64923c/.agents/skills/verify-preflight-snapshot/SKILL.md) | Individually valid fields can describe a source state that never existed. Move one timer start across each read and compare the fingerprint and flag as a pair. | Disabling the final graph comparison produced a mixed report immediately after the revision-graph read. The restored CLI passed the same local model. |

## New skills and checked controls

These comparisons ran against the named code in disposable worktrees. For the older backlog API the historical test harness is part of the control.

| Skill | What to disturb and what to observe | Red and green |
| --- | --- | --- |
| [Cold Jest startup](../../../.agents/skills/verify-jest-startup/SKILL.md) | Four cold coverage processes share two CPUs. Follow with held storage preparation and count mounts. | All four workers failed on `7a9a7c7`; all four passed at `0540612`. The held-storage assertion also passed. Timing is machine-dependent. |
| [Browser startup observer](../../../.agents/skills/verify-startup-observer-order/SKILL.md) | Force the observer to arrive before and after real app and dependency failures. Inspect the shell and local data. | #169's HTML passed both early controls and failed both late cases. #154's HTML passed all four. |
| [Expired deletion checkpoints](../../../.agents/skills/verify-expired-deletion-checkpoints/SKILL.md) | Keep the remote identity, sequence and checkpoints through deletion-marker expiry; distinguish ordinary replication from the subsequent audit and push. | The pre-#131 audit blocked the legacy room and counted the contracted deletion as pending. Both cases passed at `71a6c51`. No live provider operation. |
| [Linked timer cleanup](../../../.agents/skills/verify-linked-timer-cleanup/SKILL.md) | Hold the actual source or timer tombstone, reload in Chromium and retry using the surviving control. | Main's application code failed both cuts with #157's fixture. The first lacked a visible retry; the second retained the source at the timer-clear boundary. Both passed at `4681a64`. |
| [Interrupted activity repair](../../../.agents/skills/verify-overlap-repair-retry/SKILL.md) | Cut each of three writes, rebuild the preview after reload and compare revisions as well as final times. | The manager before #116 threw at all three cuts instead of reporting committed IDs. All three passed on #164. |
| [Backlog move recovery](../../../.agents/skills/verify-backlog-move-recovery/SKILL.md) | Keep the save and then recovery read pending when submitting a competing move. Verify contention and reopened order. | The parent of `27a0d46` admitted the second move in its contemporary harness; `27a0d46` rejected it. All three present settlement traces passed at `be7cbff`. Putting the old writer in the modern harness instead raised a missing-`replaceTasks` error before the race. |
| [Overlapping taxonomy deletes](../../../.agents/skills/verify-taxonomy-delete-overlap/SKILL.md) | Overlap the two calls across the shared config revision; check both settlements, memory and every reloaded record. | Earlier #175 passed four of eleven, including the original same-record case. Six distinct-target cases and the interrupted write failed. All eleven passed at `ef4c2f3`. |

## Families covered by direct checks or existing evidence

| Family from the register | Decision |
| --- | --- |
| Schedule order, locks, completion, gaps, stale reschedule approval, clipping and exact repair timestamps | The schedule model compares computed intervals; #156 changes the conflicting record while the form is open and observes consent and persistence; #158 checks the free interval. The fractional-second #175 fixture asserts the exact end directly. Partial repair commits have a separate skill above. |
| Local dates, sleeping timers, IDs and sorting | #150 fixes the clock and timezone and reads the saved instant, #161 varies elapsed days and checks the first local midnight. #168 fixes the clock, uses real add paths and checks cardinality and distinct IDs across all eight task-type combinations. These inputs and outcomes are explicit in their tests. |
| Form defaults, draft restoration, mode/focus, Enter submission, task editing and clear actions | Browser and integration checks cover typed drafts through refresh, corrected native submission, confirmation and reload. Historical comparisons stay in the register. |
| UI lifetime, accessibility, text and layout | Tests repeat room entry and walkthrough teardown, operate native controls, measure the actual label or card, and check literal values. Asset and DOM guards handle the published icon set and hosted markup. |
| Typed persistence, ordering, identity and extensions | Mixed-type batches check stored bodies and revisions. Taxonomy edit pairs compare unknown JSON after reload. Reordering tests compare all 72 move permutations; the additional investigation for overlapping recovery is linked above. |
| Startup readiness, recovery, restore and contract compatibility | Existing fixtures hold the first read, exercise retry states and validate supported historical shapes separately from current writes. CLI tests inspect the emitted artifact, checksum, package entry point and sanitized failure. Keep the read-only preflight skill for logically inconsistent snapshots. |
| Preview selection and cleanup, runtime matrix, worker/cache packaging and CSS | Workflow fixtures bind channel, URL, expiry and cleanup grammar across mixed inventories. Asset tests compare actual output bytes and boot a worktree-scoped server. Runtime, vendor and generated-file checks read shipped inputs. Deployed acceptance remains a separate environment with its own results. |
| Security, licensing, dependencies and operating risks | Existing policy checks retain their owners. The audit records the limits of retention simulation, remote recovery and room identity. Unresolved product decisions and inspected-only cases have no established replay outcome to turn into a skill. |

A split PR or a missed CI trigger warrants checking which tests actually ran. A new skill earns its place when it can also name the otherwise invisible condition, a historical red control, and an observable outcome on the fixed path.
