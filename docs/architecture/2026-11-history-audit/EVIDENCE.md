# Evidence register

A historical replay exercises a specific archived failure. An inspected guard records the current code or test that addresses a historical family. Each family may include both. The [summary](README.md) gives replay outcomes and the [PR index](PR-INDEX.md) covers the branches that contributed evidence.

## Scheduling and form state

Early scheduler and form changes repeatedly disagreed on task identity, time, and the next valid action. Sources include #1–5, #12, #35, #39, #43, #48–49, #78 and #89.

| Source and cause | Guard and evidence |
| --- | --- |
| `650ac0f`, `e89a7bc`, `4c6dba7`. Cascading shifts could move locked or completed tasks. | **Inspected.** The reschedule engine computes the schedule before applying the confirmation result. `__tests__/reschedule-engine.test.js`, `__tests__/integration.test.js` and `__tests__/task-management.test.js` check resulting order, locked tasks and truncation. |
| `c75363c`, `17a9ed4`. Updating form suggestions could overwrite a draft or miss Clear All. | **Replayed.** #139 follows the confirmed deletion through reload in `tests/e2e/test_task_crud.py`. `tests/e2e/test_edit_readiness.py` covers typing before the first local read returns. |
| `433ffc4`, `6b5ca26`. UTC formatting selected the preceding local day. Tests also constructed “future” tasks from a near-midnight host clock. | **Replayed.** The archived input differed by a day in Auckland. The revised scheduling fixtures use a fixed browser clock in `tests/e2e/test_schedule_gaps.py`, `tests/e2e/test_task_editing.py` and `tests/e2e/test_ui_states.py`. |
| #43, #49. Refresh could reset a conflict action or ask for the same confirmation again. | **Browser check.** `tests/e2e/test_schedule_overlaps.py` checks the conflict action through refocus and submission; `__tests__/add-task-handler.test.js` checks the next form state. |
| Pre-PR fix `56d8c00`. Styling made the inactive completion control look disabled while it remained actionable. | **Historical replay and browser check.** `tests/e2e/test_scheduled_completion.py` checks the inactive row against IndexedDB, completes the active row with Space, and then completes the newly eligible row. |
| #4, #12, #35. Native validation, Enter submission, result payloads and confirmations drifted between scheduled and backlog modes. | **Replayed for Enter.** `tests/e2e/test_task_submit.py` exercises rejection of a fractional duration and persistence after correction. **Inspected for related behavior.** `__tests__/dom-interaction.test.js`, `__tests__/unscheduled-list.test.js` and `__tests__/scheduled-task-handlers.test.js` exercise the relevant form and confirmation paths. The #4 request to remove unwanted messaging and a TODO predates later feedback changes in #49. |

Additional inspected safeguards include `__tests__/time-utils.test.js` for active and late time intervals, `__tests__/scheduled-task-renderer.test.js` for consecutive schedule gaps, and `__tests__/storage.test.js` for restoring the room’s saved tasks rather than initial placeholder rows.

## UI lifetime and task text

| Source and cause | Guard and evidence |
| --- | --- |
| #4–5, #38, #40, #48. Reinitialization registered additional callbacks on surviving elements. | **Replayed.** #137 detects an old room callback firing after rebinding. `tests/e2e/test_room_switch.py` reproduces a separate doubled Clear-menu toggle when switching rooms, now wired at page lifetime. |
| #12, #40. Saved data entered an HTML parser through hand-built markup. | **Replayed.** #136 checks the original sink using ESLint; #140 parses archived HTML without executing it. In task UI, `__tests__/task-text-boundaries.test.js` checks identity and text containing punctuation. `__tests__/modal-manager.test.js` covers the task picker. Static data and parser-context-appropriate encoding preserve literal values. |
| #81, #85, #97, #115, #133–134. Long text, nested controls and hidden panels could expand the viewport. | **Replayed for #135.** `tests/e2e/test_long_text_layout.py` measures the cards and recovery dialog. **Replayed for #85.** The parent of `90460a3` overflowed an individual label by 39 px; `tests/e2e/test_insights.py` now measures the visible label inside its own timeline block. **Inspected for related failures.** `tests/e2e/test_task_edit_layout.py` and `tests/e2e/test_mobile_task_actions.py` check geometry, saving and touch actions. |
| #82/#84, #88, #99, #113–119. Onboarding, hidden actions, taxonomy styling and overlap warnings changed with product decisions. | **Inspected.** `tests/e2e/test_activities.py` covers persisted onboarding dismissal, category color changes and live overlap repair. A temporarily hidden repair action and intentional palette changes are recorded as product decisions. |

## Persistence and concurrent writers

| Source and cause | Guard and evidence |
| --- | --- |
| #40, #48, #52–53, #56, #59–60, #67, #77, #103. Bulk writes mixed entity families, refresh could rewrite pulled data, and edits or renamed categories lost identity. | **Inspected.** Typed writes scope revisions by family. Stable identity and shared selectors read both legacy and opaque keys. See `__tests__/storage-scoping.test.js`, `__tests__/taxonomy-lossless.test.js`, `__tests__/app-lifecycle.test.js` and `tests/preview/test_taxonomy_identity_sync.py`. |
| #62, #71, #79, #81, #102. Restoring or replacing a timer could use a stale clock or duplicate a stop after a partial write. | **Replayed for stop/retry.** `__tests__/timer-stop-retry-model.test.js` drives real PouchDB. **Inspected for time display.** `tests/e2e/test_activities.py` checks reload and a stale server Date header. |
| #89, #96. A multi-document ordering write could stop halfway or conflict with a task edit. | **Inspected.** Order now lives in a single PouchDB config document. `__tests__/unscheduled-sequence-repository.test.js`, `tests/e2e/test_unscheduled_order.py` and `tests/preview/test_unscheduled_order_sync.py` exercise conflict, order and reload. |
| #115–116, #119–120. A preview could become obsolete as the running timer or activity winners changed. | **Inspected.** Revision-bound repair protects the running timer. `__tests__/activity-overlap-repair-conflict.test.js` uses real PouchDB; `tests/e2e/test_activities.py` exercises live repair. |
| #113, #124, #128–131. Startup could block a local edit, abandon a draft or leave a recovery retry visible after it settled. | **Inspected.** `tests/e2e/test_edit_readiness.py` holds the initial read and retries a failed startup. `__tests__/startup-retry-ui.test.js`, `__tests__/recovery-retry-progress.test.js` and `tests/e2e/test_guided_recovery.py` cover stale retries, stop states and reviewed recovery. |
| #126/#128, #129, #131. Throttling triggered amplification; ambiguous acknowledgements and filtered checkpoints stranded work. | **Replayed for #138 and #141.** `tests/e2e/test_sync_recreation_model.py` and `__tests__/checkpoint-transport.test.js` exercise those bounds. `tests/e2e/test_sync_throttling.py` checks the bulk-read path. Closed #126 was incorporated in #128. |

## Contracts and migrations

| Source and cause | Guard and evidence |
| --- | --- |
| #104–105, #125. Validator consumers disagreed about the contract or hash; packaging broke invocation; malformed input escaped error sanitization. | **Inspected.** `scripts/export-document-contract.mjs` pins the reviewed v1 checksum independently of browser declarations. `tests/test_document_contract_ops.py` drives CLI verification and artifact drift from other working directories; `tests/test_cloudant_contract_gate.py` exercises orphan command reporting without remote access. Security and sanitization checks remain in the suite. |
| #106–111. Earlier capture tooling could accept a mismatched target or act on a stale preflight. | **Replayed for preflight.** `tests/migrations/taxonomy_identity_v1/test_preflight_snapshot_model.py` found the timer-start counterexample on `3f4f8da` and when only final graph validation was removed. **Inspected for other operations.** Scoped packages, deterministic successors and exact-name checks guard resume and safe deletion. See `tests/migrations/taxonomy_identity_v1/test_dat_411_operation.py` and `tests/test_cloudant_migration_architecture.py`. The older backup mechanism was retired in #108. |

## CI, previews and shipped assets

| Source and cause | Guard and evidence |
| --- | --- |
| #9, #34, #80, #95–96, #106, #120. Deployment scope and stable preview identity diverged between producers and consumers. | **Replayed.** The workflow selected a different channel's URL/expiry from a mixed inventory, and a truncated branch slug failed cleanup validation. `tests/test_ci_preview_comment.py` and `tests/test_firebase_preview_channels.py` check the actual result and cleanup grammar. |
| #36, #40, #83, #87, #98, #100–101. Reused servers, unpinned environments and copied runtime assertions produced misleading CI results. | **Replayed for the Node assertion.** `tests/test_test_infrastructure.py` checks shared runtime configuration while keeping the intentional test matrix. `tests/e2e/test_server_fixture.py` checks the worktree-scoped server. |
| #90–94, #97, #104, #113, #115, #133. Builds missed generated styles, referenced unavailable icons, or shipped an invalid worker during rebasing. | **Replayed for icon names and worker syntax.** `tests/test_fontawesome_vendor_guard.py` checks icon names against the shipped CSS and verifies vendor bytes. `tests/e2e/test_pwa.py` exercises registration and offline reload. **Inspected.** CI rebuilds Tailwind and `tests/test_sw_precache_guard.py` verifies the committed manifest. |
| Dependency and workflow maintenance throughout the index. | **Inspected.** Lockfiles, isolated Jest setup, real test collection, CodeQL, the dependency-review license allowlist, and production/development audits carry the applicable constraints. Early disabled-suite and shared-global failures (#3/#4/#12/#28) are covered by explicit CI gates and fixture teardown. The audit retained the security and license-policy checks. A routine bump, superseded branch or reported advisory alone does not establish an application regression. |
| #124. The async fallback helper could register after an app module or dependency failed. | **Replayed.** `tests/e2e/test_startup_fallback.py` holds the real network responses to exercise early, late, and unavailable observers. The old HTML missed both late failures. The repaired order delivers the error and preserves a static reload path and local data. |

Inspect the release status of each branch before relying on a gate in production. The deployed preview suites listed here require their designated remote environment. This evidence register does not report a live acceptance run.

## Startup fallback replay from #169

When the app script failed to download, the page stayed on “Loading Fortudo…” instead of showing “Fortudo couldn’t load.” The Chromium test holds the fallback script, aborts the request for `app.js`, then releases the fallback script. On the old page the listener could miss the error. With #154’s script order, the listener is in place when the browser delivers it. [Original CI failure](https://github.com/iconix/fortudo/actions/runs/46301069206/job/141466093123) · [Browser test](https://github.com/iconix/fortudo/blob/c6af0833d555e1e7fb02849a3fbc3a6b58a2ee21/tests/e2e/test_startup_fallback.py)

| Build | Result with the fallback script held back |
| --- | --- |
| Main at `7a9a7c7` | 3 of 3 failed with the original message mismatch |
| #169 at `0540612` | 3 of 3 failed with the same mismatch |
| #154 at `c6af083` | 8 of 8 passed |
| #169 with #154’s HTML | 8 of 8 passed |

Main passed the opposite order, with the listener loaded first. On the combined build, #169’s original case and all nine #154 fallback checks also passed. The late-script case uses the Reload link and checks the URL, the saved draft in session storage, and the task in IndexedDB.

### Rerun the comparison

From the repository root in Bash or Git Bash, create a fresh worktree. Keep #154’s test in a separate file so the same assertions run against each page and #169’s original test stays available.

```bash
git fetch origin main refs/pull/154/head refs/pull/169/head
git worktree add --detach ../fortudo-fallback-replay 7a9a7c7
cd ../fortudo-fallback-replay
git show c6af083:tests/e2e/test_startup_fallback.py > tests/e2e/test_154_replay.py
uv run --locked playwright install chromium

test_file=tests/e2e/test_154_replay.py
case_name=test_failed_boot_can_reload_without_losing_local_data
late_app() {
    uv run --locked pytest -q "${test_file}::${case_name}[late-app]"
}

late_app                                            # main: expect the message mismatch
uv run --locked pytest -q "${test_file}::${case_name}[early-app]"  # main control: pass
git switch --detach 0540612
late_app                                            # #169: expect the same mismatch
git switch --detach c6af083
late_app                                            # #154: pass
git switch --detach 0540612
git restore --source=c6af083 -- public/index.html
late_app                                            # #169 with #154’s HTML: pass
uv run --locked pytest -q "tests/e2e/test_startup_fallback.py::${case_name}[app]" "$test_file"
```

Run each `late_app` call three times on the old pages and eight times on the fixed pages to match the table. The final command should report ten passes. The fixture serves the current worktree and blocks service workers for the race, so the combined case needs only the HTML change.

## Interrupted timer writes on the shared stop path

On #175 (`79f3d68`), the model from #144 (`f3cbeb5`) failed six tests and passed nine. Each row below failed twice, once with an immediate retry and once with the manager reloaded from PouchDB before retrying. The model uses the production `stopTimerAt` path and starts a competing stop while the first is in flight.

| Interrupted write | #175 alone | #175 with #144 applied |
| --- | --- | --- |
| Clear a current timer after its activity was saved | Retrying at 10:45 changed the saved 10:30 stop to 10:45, extending a 30-minute activity to 45 minutes. | One 30-minute activity remained, ending at 10:30. |
| Clear a legacy timer after its activity was saved | The retry saved a second activity. | The retry found the original activity by its saved ID and kept the 10:30 stop. |
| Save a legacy timer’s activity ID before writing the activity | The first stop skipped the ID write and returned success. The injected interruption never fired. | The first stop surfaced the write failure. The retry completed the activity once at 10:45. |

With #144 applied, all six cases passed. The model checks the stored activity, the in-memory list and removal of the running timer. The full model and activity-timer suite passed together, **54 of 54 tests**. This replay covers one client and one room using PouchDB’s memory adapter.

### Rerun the timer replay

From a Fortudo clone in Bash or Git Bash, create a fresh detached worktree. The first Jest command should report **6 failed, 9 passed**. Continue after that expected failure. The second step applies #144’s changes to the timer manager and its existing test suite. Both runs use the identical model.

```bash
git fetch origin refs/pull/144/head refs/pull/175/head
git worktree add --detach ../fortudo-timer-replay 79f3d68
cd ../fortudo-timer-replay
npm ci
model=__tests__/timer-stop-retry-model.test.js
suite=__tests__/activity-timer.test.js
git restore --source=f3cbeb5 -- "$model"
npm test -- --runInBand --runTestsByPath "$model"

git diff f3cbeb5^ f3cbeb5 -- public/js/activities/manager.js "$suite" | git apply --3way
npm test -- --runInBand --runTestsByPath "$model" "$suite"
```

## Timestamp rounding and overlapping category deletes

Both bugs reproduced on `main` at `7a9a7c7`. Its unchanged Jest coverage run passed all 2,053 tests in 96 suites. The hosted push run on the same commit passed both Node test jobs and Playwright. [Main CI run](https://github.com/iconix/fortudo/actions/runs/45535325215)

| Production code | Tests in the two affected suites | Result |
| --- | --- | --- |
| Main, `7a9a7c7` | Original activity-manager and taxonomy-mutations tests | 63 passed |
| Same main commit | Only the two test files from #175 | 2 failed, 62 passed |
| #175, `744774e` | Identical test files | 64 passed |

**Overlap repair.** The original test started the live timer at 09:44:00.000 UTC, so rounding to a whole minute left its expected boundary intact. The strengthened test starts it at 09:44:16.234. Main kept that timestamp in the timer reference but proposed ending the saved activity at 09:44:00.000, losing 16.234 seconds. Its minute comparison called `setSeconds(0, 0)` on the same Date used to build the repair. On #175 the comparison works on a copy and the proposed end matches the exact start.

**Double delete.** Two calls to `deleteCategory('work/deep')` start before either finishes checking references in PouchDB. Main captures the same array index twice. After the first splice, the second splice removes the next category, `work/meetings`. Looking up that neighbor returned `null` before reload. On #175 each call looks up the record again after the reference check. The replay verifies that the neighbor keeps its original ID before and after reloading the taxonomy, and that the intended category is gone after reload. [Fix and regression checks in #175](https://github.com/iconix/fortudo/pull/175/commits/744774e34ebc56e8d9fff00da445a8ae1a5265da)

### Rerun both cases

In Bash or Git Bash, use a fresh worktree. The middle Jest invocation should fail both cases. Run the final commands after that expected failure.

```bash
git fetch origin main refs/pull/175/head
git worktree add --detach ../fortudo-pair-replay 7a9a7c7
cd ../fortudo-pair-replay
npm ci
suites=(__tests__/activity-manager.test.js __tests__/taxonomy-mutations.test.js)
npm run test:coverage -- --runInBand
npm test -- --runInBand --runTestsByPath "${suites[@]}"

git restore --source=744774e --worktree -- "${suites[@]}"
npm test -- --runInBand --runTestsByPath "${suites[@]}"

git restore --worktree -- "${suites[@]}"
git switch --detach 744774e
npm test -- --runInBand --runTestsByPath "${suites[@]}"
```

## Overlapping group and category deletes

The single-category replay above missed a conflict between two *different* deletions. Groups and categories share one PouchDB config document. At the earlier #175 head, two valid deletions could read the same revision. The first write committed, the second returned HTTP 409, and the second target reappeared on reload. Looking up a record again before splicing fixed the same-record case, but could not prevent that write conflict.

The same ten cases ran on each revision with the PouchDB memory adapter. Each starts two calls without awaiting the first, waits for both outcomes, reloads the taxonomy from the database, and compares **every group and category** with the expected records, including IDs. It also checks the pre-reload snapshot and each caller's outcome. The seeded `work` group has several children, so deleting `work/deep` still leaves it ineligible for deletion.

| Overlapping calls | Main, `7a9a7c7` | Earlier #175, `744774e` | Fixed #175, `ef4c2f3` |
| --- | --- | --- | --- |
| Same group twice (`personal`), or same category twice (`work/deep`) | The target stayed deleted on reload and the neighbor survived on disk. Before reload, the neighbor (`break` or `work/meetings`) was missing in memory. Second call returned 409. | Both calls fulfilled. Only the target disappeared, before and after reload. | Same result as earlier #175. |
| Different groups (`personal`, `break`), in each order | Only the first target stayed deleted after reload. Second call returned 409. | Same as main. | Both calls fulfilled. Both targets stayed deleted in either order. |
| Different categories (`work/deep`, `work/meetings`), in each order | Only the first target stayed deleted after reload. Second call returned 409. | Same as main. | Both calls fulfilled. Both targets stayed deleted in either order. |
| Unrelated group and category (`personal`, `work/deep`), in each order | Only the first target stayed deleted after reload. Second call returned 409. | Same as main. | Both calls fulfilled. Both targets stayed deleted in either order. |
| Parent and child (`work`, `work/deep`), in each order | Parent delete rejected because it still had children. Only the child was removed. | Same as main. | Same as main. |
| **Ten-case result** | **2 passed, 8 failed** | **4 passed, 6 failed** | **10 passed** |

An eleventh case interrupts the first category write and allows the pending group delete to finish. On both older revisions the category call rejected, yet both records were absent after reload: the subsequent group write included the failed in-memory category removal. On the fix, the category keeps its ID and the group stays deleted. The fixed paths serialize deletes within one loaded taxonomy, persist the proposed snapshot, and update memory after the write succeeds. This replay exercises one client and one room. [Fix and replay in #175](https://github.com/iconix/fortudo/pull/175/commits/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf)

### Rerun the eleven deletion cases

Use Bash or Git Bash in a fresh worktree. Only the regression test file is brought across revisions. The first two Jest invocations should fail; the expected pass counts across all eleven are 2, 4, and 11 respectively.

```bash
git fetch origin main refs/pull/175/head
git worktree add --detach ../fortudo-taxonomy-delete-replay 7a9a7c7
cd ../fortudo-taxonomy-delete-replay
npm ci
suite=__tests__/taxonomy-mutations.test.js
for rev in 7a9a7c7 744774e ef4c2f3; do
    git switch --detach "$rev" || break
    git restore --source=ef4c2f3 --worktree -- "$suite" || break
    npm test -- --runInBand --runTestsByPath "$suite" -t 'overlapping taxonomy deletes|a failed category delete'
    git restore --worktree -- "$suite" || break
done
```

## Failure modes recorded in the docs

| What can go wrong | Evidence and current coverage |
| --- | --- |
| A device keeps a deletion marker after the cloud forgets the record. An older marker could block editing. A newer marker could trigger another upload of the deletion. | The [retention review](../TOMBSTONE-RETENTION-REVIEW.md) records both outcomes with working replication checkpoints. The local PouchDB suite exercises expiry, restart, and retry. The fixture reproduces the observable missing revision. The provider's cause in the live incident remains uncertain. See `__tests__/sync-tombstone-retention.test.js`. |
| Recovery can reject readable historical data if it applies today's rules for new writes to every downloaded record. | The [incident review](../DAT-411-RECOVERY-REVIEW.md) records 17 revisions that failed the writer rules and passed the read rules in a scan of 1,817 cloud revisions. The present checks exercise reading supported older records and loading them without changing their revisions. See `__tests__/recovery-read-compatibility.test.js` and `__tests__/recovery-hydration.test.js`. |
| A device that reopens after midnight can record a running timer against the wrong day. The timer may also still be loading when the date changes. | The [activity design](../../plans/design/2026-03-16-fortudo-activities-design.md) specifies the local midnight boundary. `__tests__/app-lifecycle.test.js` checks an overnight restore, a live midnight tick, and waiting for the first local read before changing the timer. These are current tests of the documented requirement. |
| Two scheduled tasks created in the same millisecond shared an ID. The second add skipped insertion, so the sorting test saw a missing task. | On the [PWA plan](../../plans/implementation/2026-07-07-pwa.md) base (`ae99fa0`), both original sorting tests failed at 09:30 and 23:30 when `Date.now()` stayed fixed. Both passed at 09:30 when only `Date.now()` advanced by 1 ms per call. The parent of [PR #96](https://github.com/iconix/fortudo/pull/96) still failed. Its merge (`69e3a37`) preserved the random part of each task ID and passed. Applying only its two ID assignments to the original base also passed. [PR #103](https://github.com/iconix/fortudo/pull/103) later introduced secure UUIDs. Both tests passed under the same three clock settings on main (`7a9a7c7`) and the combined audit branch (`35511fe`). |

The [taxonomy manager proposal](../../product/TAXONOMY-MANAGER-UX-POV.md) leaves permanent deletion after first save as an open product decision. The [retention review](../TOMBSTONE-RETENTION-REVIEW.md) also leaves reconciliation with a device offline beyond the retention window open. Either change needs a product or data-retention decision before it can supply a regression test's expected outcome.

## Property checks beyond scheduling

The starting revision for this pass was `7a9a7c7`. Four checks failed on that revision. Six more passed on that revision and failed when a specific safeguard was removed or changed. The cases below specify the inputs the tests enumerate.

| Family | Invariant and evidence |
| --- | --- |
| Preview cleanup | Six impossible timezone offsets reached the expiry comparison. All six now raise a parse error. The selected IDs also stay the same across 24 orderings, three equivalent timestamp spellings and duplicate inventory rows. [#159](https://github.com/iconix/fortudo/pull/159) |
| Offline asset versions | A file named `a` containing `b` and an empty file named `ab` produced the same version. The new encoding has an unambiguous boundary because filenames cannot contain NUL and the content digest always occupies 32 bytes. Twelve manifests exercise the former ambiguity. The final 48-bit digest can still collide. [#160](https://github.com/iconix/fortudo/pull/160) |
| Sleeping timers | After a two- or four-day sleep the live timer stopped at midnight on the wake date. One-, two- and four-day wakeups now give the same first local midnight after starting. [#161](https://github.com/iconix/fortudo/pull/161) |
| Walkthrough lifetime | Starting a new walkthrough then closing the old session removed the new panel. Exercise all nine pairs of old and current steps against the walkthrough API. [#162](https://github.com/iconix/fortudo/pull/162) |
| Backlog order | For three cards there are 72 combinations of order, source and destination. Each reopened sequence matches a remove-and-insert model, with task records preserved. Shifting insertion one slot broke the check. A second move is held during a write and during recovery. The parent of `27a0d46` accepted both moves together. The fixed commit returned `unavailable` for the second move. The new traces check success, reload and rollback. [#163](https://github.com/iconix/fortudo/pull/163) |
| Interrupted activity repairs | Interrupt each of three writes, reload PouchDB and retry. Committed rows keep their revisions and all remaining repairs finish. The repair implementation from the parent of `2cf9120` threw at all three interruptions. Discarding the committed IDs on the current implementation failed at the two partial-write boundaries. [#164](https://github.com/iconix/fortudo/pull/164) |
| Typed storage | Eight mixed-batch cases vary foreign type, prior loading and row order. Task writes and deletes preserve each foreign body and revision. The parent of `e260f70` deleted both a config and an activity when saving tasks. The fixed commit kept both. Removing the current stored-type guard also failed the property. [#165](https://github.com/iconix/fortudo/pull/165) |
| Recovery compatibility | Six supported record shapes, five writer metadata values and four extension values yield 120 readable inputs and 120 empty-ID controls. Using the write validator, as recovery did in `9bc2e21`, rejected the first readable historical task with `FDC_CONTRACT_VERSION`. [#166](https://github.com/iconix/fortudo/pull/166) |
| Taxonomy persistence | Reload after each of 16 operation pairs. Unfamiliar JSON must stay attached to the same root, group and category. The serializer from the parent of `ffe086d` lost the root extension on the first edit. Serializing only canonical fields had the same effect. [#167](https://github.com/iconix/fortudo/pull/167) |
| Task identity | Freeze the clock and create three tasks in all eight scheduled/backlog combinations. All eight lose tasks when the UUID looks valid but repeats within one millisecond. The original timestamp-only failure is recorded above. [#168](https://github.com/iconix/fortudo/pull/168) |
| Task text | Cross eight benign IDs with eight descriptions through scheduled view, scheduled edit and backlog edit. Restoring the scheduled renderer from main broke four ID cases. The original punctuation and security checks remain. [#147](https://github.com/iconix/fortudo/pull/147) |

For the other rows in this register, the existing gates supply different kinds of evidence. The sync recreation, checkpoint retry, timer stop, migration preflight and startup observer PRs exercise bounded event orders. Room picker ownership, page listeners, scheduling forms and responsive layout have browser or DOM assertions. The edit-readiness browser test already varies the initial contract or preparation outcome across six states. The deletion-marker suite exercises missing and live records, conflicting leaves, retry, recreation and failed comparisons against PouchDB. Contract artifact, runtime, icon, hosting, security and license checks inspect their declared inputs. These results support the specific guarantees and boundaries recorded for each family. They do not establish a universal proof about every room, browser, provider or future product decision.
