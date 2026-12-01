# Production subsystem map

Fortudo keeps each room’s tasks, activities and settings in local PouchDB and can synchronize them with a remote CouchDB or Cloudant database. The schedule and backlog record intended work. Activities and the running timer record actual work. Both use the room’s taxonomy for categories.

This map describes the application reviewed in [PR #175](https://github.com/iconix/fortudo/pull/175) at `ef4c2f3`. Source links point to that revision so a reader can follow the same paths from the audit branch.

```mermaid
flowchart TD
    Boot["Room startup and lifecycle"] --> Tasks["Schedule and backlog"]
    Boot --> Activities["Activity log and timer"]
    Boot --> Settings["Settings"]
    Settings --> Taxonomy["Groups and categories"]
    Taxonomy --> Tasks
    Taxonomy --> Activities
    Tasks --> Insights["Insights and repair preview"]
    Activities --> Insights
    Insights -->|apply selected repairs| Activities
    Tasks --> Local["Room database · PouchDB"]
    Activities --> Local
    Taxonomy --> Local
    Local <--> Sync["Sync manager and transport"]
    Sync <--> Remote["Remote CouchDB or Cloudant"]
    Recovery["Recovery and restore"] <--> Local
    Worker["Offline asset cache"] --> Boot
```

## Where to start in the code

| Subsystem | Responsibility | Entry points |
| --- | --- | --- |
| Room startup and lifecycle | Selects the room, opens local storage, loads its state, binds controls, and tears down the previous session. Edit readiness gates actions while storage preparation is in progress. | [App entry point](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/app.js) · [Room lifecycle](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/app-lifecycle.js) |
| Scheduled tasks | Creates, edits, completes and deletes tasks. The reschedule engine calculates placement around locked or completed work. Handlers ask for confirmation and renderers show the proposed action. | [Task manager](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/tasks/manager.js) · [Reschedule engine](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/reschedule-engine.js) |
| Unscheduled backlog | Uses the same task records as the schedule. Manual card order has its own config document, move logic and recovery after a failed write. | [Sequence operations](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/tasks/unscheduled-sequence.js) · [Sequence repository](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/tasks/unscheduled-sequence-repository.js) |
| Activity log and timer | Manages manual activity entries and starts, replaces or stops the running timer. A timer started from the backlog also carries the identity of its source task. | [Activity manager](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/activities/manager.js) · [Activity handlers](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/activities/handlers.js) |
| Insights and overlap repair | Compares planned and actual time, calculates category totals and trends, and identifies overlapping activities. Insights offers a repair preview. The activity manager applies the selected changes. | [Insights model](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/activities/insights-model.js) · [Repair preview](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/activities/overlap-repair-preview.js) |
| Settings and taxonomy | Settings presents the editors. Taxonomy owns group and category identities, legacy keys, colors, archive and restore, and deletion checks. Both record types share one stored document. | [Taxonomy settings](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/settings/taxonomy-settings.js) · [Store](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/taxonomy/taxonomy-store.js) · [Mutations](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/taxonomy/taxonomy-mutations.js) |
| Shared UI and coordination | Refreshes affected views after task and activity operations. Shared modules manage dialogs, notifications and editable form state when a render replaces a control. | [App coordinator](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/app-coordinator.js) · [DOM renderer](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/dom-renderer.js) · [Form interaction state](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/tasks/form-interaction-state.js) |
| Local storage and contracts | Reads and writes the active room’s PouchDB documents, tracks revisions, and checks individual batch results. Document contracts define valid shapes and transitions. | [Storage](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/storage.js) · [Document contract](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/document-contract.js) |
| Sync and transport | Compares local and remote state, schedules pushes and pulls, and handles reconnects, throttling and checkpoint acknowledgements. Local persistence and remote acknowledgement can succeed or fail independently. | [Sync manager](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/sync-manager.js) · [Sync contract](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/sync-contract.js) · [Transport](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/sync-transport.js) |
| Recovery and restore | Builds and verifies recovery bundles and guides the user through a reviewed restore. Its read rules accept supported historical records that can predate the current write contract. | [Local recovery](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/local-recovery.js) · [Guided recovery](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/guided-recovery.js) · [Read compatibility](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/recovery-read-compatibility.js) |
| Offline shell and startup fallback | The service worker caches and serves app assets. A standalone startup script can show a reload action when an app module fails to load. | [Service worker](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/sw.js) · [Startup fallback](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/startup-fallback.js) |

## Three paths across subsystem boundaries

**Open a room.** The room boot queue hands the selected room to the app. Startup prepares storage, reads saved tasks, backlog order, activities, taxonomy and settings, and connects the room’s views. A synced room can show local data while storage preparation continues. When switching rooms, a page-level control can survive the old session, so its callback must point to the new one. [Room boot queue](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/room-boot-queue.js) · [Edit readiness](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/edit-readiness.js)

**Edit a scheduled task.** The inline form submits to a scheduled-task handler. The task manager asks the scheduling engine how the change affects other tasks. If confirmation is required, the UI presents that decision before applying the change. The local write, the subsequent view refresh and remote sync each have their own observable outcome. [Scheduled-task handlers](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/tasks/scheduled-handlers.js) · [App coordinator](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/app-coordinator.js)

**Stop a timer started from the backlog.** The activity handler calls the timer stop path. At this revision that path saves the completed activity and clears the running timer. The handler then consumes the source backlog task and announces the completed activity. Three records are involved. A saved activity alone cannot tell you whether the timer was cleared or the task was removed. The [linked-timer cleanup replay](https://github.com/iconix/fortudo/pull/157) exercises an interruption at each cleanup write. [Activity handlers](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/activities/handlers.js) · [Running-activity repository](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/public/js/activities/running-activity-repository.js)

The storage boundary also explains the overlapping-delete bug. Deleting a group and deleting a category look independent in Settings, but both update the same taxonomy revision. Backlog reordering writes a separate ordering document, so its recovery check follows that document and the affected task identities. [Overlapping taxonomy delete evidence](2026-11-history-audit/EVIDENCE.md#overlapping-group-and-category-deletes)

## Outside the browser

Build scripts generate the offline precache and vendor browser dependencies. Deployment workflows build, publish and clean up Firebase previews. Contract and migration tools validate artifacts, plan changes and operate on Cloudant data. These entry points run independently of the room UI. [Precache generator](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/scripts/generate-sw-precache.mjs) · [Preview channels](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/scripts/firebase_preview_channels.py) · [CI and deployment](https://github.com/iconix/fortudo/blob/ef4c2f34e47ccbc2a985d7c54aa17d0974f5e6bf/.github/workflows/ci-cd.yml) · [Cloudant migration toolkit](../operations/CLOUDANT-MIGRATION-TOOLKIT.md)
