"""Replay independent schedules converging in two local PouchDB room copies."""

import pytest
from playwright.sync_api import expect, sync_playwright

from tests.e2e.helpers import launch_e2e_page, seed_and_enter_room


@pytest.mark.parametrize("reverse", [False, True])
@pytest.mark.parametrize("nested", [True, False])
def test_synced_schedule_overlap(app_server, reverse, nested):
    with sync_playwright() as playwright:
        browser, context, page = launch_e2e_page(playwright)
        try:
            seed_and_enter_room(page, "overlap-replay")
            snapshot = page.evaluate(
                """async ([reverse, nested]) => {
                    const room = new PouchDB('fortudo-overlap-replay');
                    const peer = new PouchDB('peer-overlap-replay');
                    const stamp = (h, m) => {
                        const date = new Date();
                        date.setHours(h, m, 0, 0);
                        return date.toISOString();
                    };
                    const task = (id, start, end, duration) => ({
                        _id: id, id, docType: 'task', type: 'scheduled', description: id,
                        status: 'incomplete', startDateTime: start, endDateTime: end, duration
                    });
                    const long = task('Long task', stamp(9, 0), stamp(10, 0), 60);
                    const others = nested ? [
                        task('First short task', stamp(9, 10), stamp(9, 20), 10),
                        task('Second short task', stamp(9, 30), stamp(9, 45), 15)
                    ] : [task('Adjacent task', stamp(10, 0), stamp(10, 15), 15)];
                    const [first, second] = reverse ? [peer, room] : [room, peer];
                    await first.put(long);
                    for (const doc of others) await second.put(doc);
                    await room.replicate.from(peer);
                    await peer.replicate.from(room);
                    const keys = [long, ...others].map(doc => doc.id);
                    const read = async db => (await db.allDocs({keys, include_docs: true}))
                        .rows.map(row => row.doc);
                    const copies = [await read(room), await read(peer)];
                    await Promise.all([room.close(), peer.close()]);
                    return copies;
                }""",
                [reverse, nested],
            )
            assert snapshot[0] == snapshot[1]
            page.reload()
            for task in snapshot[0]:
                expect(page.locator(".task-description").get_by_text(task["id"], exact=True)).to_be_visible()
            stored = page.evaluate(
                """async keys => {
                    const db = new PouchDB('fortudo-overlap-replay');
                    const rows = await db.allDocs({keys, include_docs: true});
                    await db.close();
                    return rows.rows.map(row => row.doc);
                }""",
                [task["_id"] for task in snapshot[0]],
            )
            assert stored == snapshot[0]
            notice = page.locator("#saved-schedule-overlaps")
            if nested:
                expect(notice).to_contain_text("Long task overlaps First short task")
                expect(notice).to_contain_text("Long task overlaps Second short task")
            else:
                expect(notice).to_be_hidden()
        finally:
            context.close()
            browser.close()


@pytest.mark.parametrize("dense", [False, True], ids=["midnight", "dense"])
def test_saved_overlap_notice_remains_usable(app_server, dense):
    with sync_playwright() as playwright:
        browser, context, page = launch_e2e_page(playwright, context_options={"timezone_id": "UTC"})
        try:
            page.clock.install(time="2026-12-01T23:59:00Z")
            page.clock.pause_at("2026-12-01T23:59:50Z")
            tasks = [
                {"_id": f"task-{i:03}", "id": f"task-{i:03}", "description": f"Task {i:03}",
                 "docType": "task", "type": "scheduled", "status": "completed", "duration": 60,
                 "startDateTime": "2026-12-01T09:00:00Z", "endDateTime": "2026-12-01T10:00:00Z"}
                for i in range(512 if dense else 2)
            ]
            if not dense:
                tasks.append({"_id": "backlog", "id": "backlog", "description": "Edit me",
                              "docType": "task", "type": "unscheduled", "status": "incomplete",
                              "estDuration": 30, "priority": "medium"})
            seed_and_enter_room(page, "overlap-notice", tasks)
            notice = page.locator("#saved-schedule-overlaps")
            expect(notice).to_contain_text("Task 000 overlaps Task 001")
            if dense:
                expect(page.locator("#scheduled-task-list .task-description")).to_have_count(512)
                expect(notice.locator("li")).to_have_count(25)
                notice.get_by_role("button", name="Next overlaps").click()
                expect(notice).to_contain_text("Task 000 overlaps Task 026")
                notice.get_by_role("button", name="Previous overlaps").click()
                expect(notice).to_contain_text("Task 000 overlaps Task 001")
            else:
                card = page.locator('#unscheduled-task-list [data-task-id="backlog"]').first
                card.locator('button[aria-haspopup="menu"]').click()
                card.locator(".btn-edit-unscheduled").click()
                draft = card.locator('form input[type="text"]')
                draft.fill("Keep my draft")
                page.clock.fast_forward(70_000)
                expect(notice).to_be_hidden()
                expect(draft).to_have_value("Keep my draft")
                expect(draft).to_be_focused()
        finally:
            context.close()
            browser.close()
