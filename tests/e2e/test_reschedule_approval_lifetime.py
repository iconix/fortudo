import pytest
from playwright.sync_api import expect, sync_playwright

from scripts.e2e_helpers import build_relative_day_scheduled_task_doc
from tests.e2e.helpers import launch_e2e_page, seed_and_enter_room


@pytest.fixture
def schedule(app_server):
    with sync_playwright() as playwright:
        browser, context, page = launch_e2e_page(playwright, context_options={"timezone_id": "UTC"})
        try:
            page.clock.set_fixed_time("2026-07-07T08:00:00Z")
            docs = [
                build_relative_day_scheduled_task_doc(
                    page, doc_id=task_id, description=task_id, day_offset=0,
                    start_hour=10, start_minute=minute, duration_minutes=15,
                )
                for task_id, minute in [("task-a", 0), ("task-b", 15)]
            ]
            seed_and_enter_room(page, "approval-refresh", docs)
            yield page
        finally:
            context.close()
            browser.close()


def change_saved_task(page, old, new=None):
    page.evaluate("""async ([old, id]) => {
        const { getDb, loadTasks } = await import('/js/storage.js');
        const { updateTaskStateFromStorage } = await import('/js/tasks/manager.js');
        const db = getDb();
        const original = await db.get(old);
        const { _rev, ...rest } = original;
        await db.remove(original);
        if (id) await db.put({...rest, id, _id: id, description: id});
        updateTaskStateFromStorage(await loadTasks());
    }""", [old, new])


def assert_schedule(page, expected):
    states = page.evaluate("""async () => {
        const { loadTasks } = await import('/js/storage.js');
        const { getTaskState } = await import('/js/tasks/manager.js');
        const rows = tasks => tasks.map(t => [t.id, t.startDateTime.slice(11, 16)]).sort();
        return [rows(getTaskState()), rows(await loadTasks())];
    }""")
    assert states == [expected, expected]


def draft_add(page):
    form = page.locator("#task-form")
    form.locator('[name="description"]').fill("New task")
    form.locator('[name="start-time"]').fill("10:00")
    form.locator('[name="duration-minutes"]').fill("30")
    expect(page.locator("#overlap-warning")).to_contain_text("task-a")
    return form.locator('button[type="submit"]')


def draft_inline(page):
    page.locator("#view-task-task-a .btn-edit").evaluate("(el) => el.click()")
    form = page.locator("#edit-task-task-a")
    form.locator('[name="start-time"]').fill("10:15")
    expect(form.locator(".edit-overlap-warning")).to_contain_text("task-b")
    return form.locator(".btn-save-edit")


def test_unchanged_inline_preview_saves_without_a_second_prompt(app_server, schedule):
    draft_inline(schedule).click()
    expect(schedule.locator("#edit-task-task-a")).to_be_hidden()
    expect(schedule.locator("#custom-confirm-modal")).to_be_hidden()
    assert_schedule(schedule, [["task-a", "10:15"], ["task-b", "10:30"]])


def test_closing_an_editor_changes_the_reviewed_conflicts(app_server, schedule):
    schedule.evaluate("""async () => {
        const m = await import('/js/tasks/manager.js');
        m.editTask(m.getTaskIndex('task-b'));
    }""")
    submit = draft_add(schedule)
    expect(schedule.locator("#overlap-warning")).not_to_contain_text("other")
    schedule.evaluate("""async () => {
        const m = await import('/js/tasks/manager.js');
        m.cancelEdit(m.getTaskIndex('task-b'));
    }""")
    submit.click()
    expect(schedule.locator("#custom-confirm-modal")).to_be_visible()
    schedule.locator("#cancel-custom-confirm-modal").click()
    assert_schedule(schedule, [["task-a", "10:00"], ["task-b", "10:15"]])


def test_deleted_inline_target_stays_deleted_after_ok(app_server, schedule):
    submit = draft_inline(schedule)
    change_saved_task(schedule, "task-b", "task-c")
    submit.click()
    expect(schedule.locator("#custom-confirm-modal")).to_be_visible()
    change_saved_task(schedule, "task-a")
    schedule.locator("#ok-custom-confirm-modal").click()
    expect(schedule.locator("#custom-alert-modal")).to_be_visible()
    assert_schedule(schedule, [["task-c", "10:15"]])


def test_changed_conflict_stays_put_after_ok(app_server, schedule):
    submit = draft_add(schedule)
    change_saved_task(schedule, "task-a", "task-c")
    submit.click()
    expect(schedule.locator("#custom-confirm-modal")).to_be_visible()
    change_saved_task(schedule, "task-c", "task-d")
    schedule.locator("#ok-custom-confirm-modal").click()
    expect(schedule.locator("#custom-alert-modal")).to_be_visible()
    assert_schedule(schedule, [["task-b", "10:15"], ["task-d", "10:00"]])


@pytest.mark.parametrize("case, expected_start, expected_end", [
    ("overnight-lock", "2026-07-08T00:15:00.000Z", "2026-07-08T00:30:00.000Z"),
    ("open-across-midnight", "2026-07-07T23:45:00.000Z", "2026-07-08T00:00:00.000Z"),
    ("add-after-lock", "2026-07-08T00:15:00.000Z", "2026-07-08T00:30:00.000Z"),
])
def test_confirmation_preserves_reviewed_instant(app_server, case, expected_start, expected_end):
    with sync_playwright() as playwright:
        browser, context, page = launch_e2e_page(playwright, context_options={"timezone_id": "UTC"})
        try:
            page.clock.set_fixed_time("2026-07-07T23:38:00Z")
            conflict = build_relative_day_scheduled_task_doc(
                page, doc_id="conflict", description="Existing", day_offset=0,
                start_hour=23, start_minute=45, duration_minutes=30,
            )
            conflict["locked"] = case != "open-across-midnight"
            source = {
                "_id": "source", "id": "source", "docType": "task", "type": "unscheduled",
                "description": "Move me", "status": "incomplete", "priority": "medium",
                "estDuration": 15,
            }
            seed_and_enter_room(page, "approval-midnight", [source, conflict])
            if case == "add-after-lock":
                form = page.locator("#task-form")
                form.locator('[name="description"]').fill("Added")
                form.locator('[name="start-time"]').fill("23:45")
                form.locator('[name="duration-minutes"]').fill("15")
                form.locator('button[type="submit"]').click()
                description = "Added"
            else:
                page.evaluate("""async () => {
                    const {handleConfirmScheduleTask} = await import('/js/tasks/unscheduled-handlers.js');
                    window.scheduleFinished = handleConfirmScheduleTask('source', '23:45', 15);
                }""")
                description = "Move me"
            dialog = page.locator("#custom-confirm-modal")
            expect(dialog).to_be_visible()
            if case == "open-across-midnight":
                expect(dialog).to_contain_text("Reschedule")
                page.clock.set_fixed_time("2026-07-08T00:01:00Z")
            else:
                expect(dialog).to_contain_text("00:15 on 2026-07-08")
            page.locator("#ok-custom-confirm-modal").click()
            if case != "add-after-lock":
                page.evaluate("window.scheduleFinished")
            page.wait_for_function("""async description => {
                const {loadTasks} = await import('/js/storage.js');
                return (await loadTasks()).some(t => t.description === description && t.type === 'scheduled');
            }""", arg=description)
            actual = page.evaluate("""async description => {
                const {loadTasks} = await import('/js/storage.js');
                const {getTaskState} = await import('/js/tasks/manager.js');
                return [getTaskState(), await loadTasks()].map(tasks => {
                    const task = tasks.find(t => t.description === description);
                    return [task.startDateTime, task.endDateTime];
                });
            }""", description)
            assert actual == [[expected_start, expected_end]] * 2
        finally:
            context.close()
            browser.close()


@pytest.mark.parametrize("decision", ["cancel", "ok"])
def test_locked_replacement_requires_fresh_approval(app_server, schedule, decision):
    submit = draft_inline(schedule)
    original_revision = schedule.evaluate("""async () => {
        const {getDb, loadTasks} = await import('/js/storage.js');
        const {updateTaskStateFromStorage} = await import('/js/tasks/manager.js');
        const db = getDb();
        const original = await db.get('task-b');
        const {_rev, ...fields} = original;
        await db.remove(original);
        await db.put({...fields, id: 'task-c', _id: 'task-c', description: 'Lock', locked: true});
        const added = await db.put({...fields, id: 'task-d', _id: 'task-d', description: 'Pickup',
            startDateTime: '2026-07-07T10:30:00.000Z', endDateTime: '2026-07-07T10:45:00.000Z'});
        updateTaskStateFromStorage(await loadTasks());
        return added.rev;
    }""")
    submit.click()
    dialog = schedule.locator("#custom-confirm-modal")
    schedule.wait_for_function("""() => !document.querySelector('#custom-confirm-modal.hidden')
        || !document.querySelector('#edit-task-task-a')""")
    original = [["task-a", "10:00"], ["task-c", "10:15"], ["task-d", "10:30"]]
    assert_schedule(schedule, original)
    expect(dialog).to_be_visible()
    expect(dialog).to_contain_text("10:30")
    expect(dialog).to_contain_text("Pickup")
    expect(dialog).to_contain_text("10:45")
    schedule.locator(f"#{decision}-custom-confirm-modal").click()
    if decision == "cancel":
        expect(schedule.locator("#custom-alert-modal")).to_be_visible()
        assert_schedule(schedule, original)
        revision = schedule.evaluate("""async () => {
            const {getDb} = await import('/js/storage.js');
            return (await getDb().get('task-d'))._rev;
        }""")
        assert revision == original_revision
    else:
        expect(schedule.locator("#edit-task-task-a")).to_be_hidden()
        assert_schedule(schedule, [["task-a", "10:30"], ["task-c", "10:15"], ["task-d", "10:45"]])
