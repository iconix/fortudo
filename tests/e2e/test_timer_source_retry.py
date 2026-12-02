import pytest
from playwright.sync_api import expect, sync_playwright

from scripts.e2e_helpers import start_timer_from_unscheduled_task
from tests.e2e.helpers import activities_config, launch_e2e_page, seed_and_enter_room


@pytest.mark.parametrize("interrupt_id", ["task-source", "config-running-activity"])
def test_retry_source_cleanup_after_reload(app_server, interrupt_id):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(p)
        try:
            task = dict(_id="task-source", id="task-source", docType="task", type="unscheduled",
                        description="Linked work", status="incomplete", priority="medium", estDuration=15)
            seed_and_enter_room(page, "source-retry", [activities_config(), task])
            start_timer_from_unscheduled_task(page, "task-source", "Linked work")
            page.evaluate("""async interruptId => {
                const db = (await import('/js/storage.js')).getDb();
                const put = db.put.bind(db);
                db.put = (doc, ...args) => {
                    if (doc._id === interruptId && doc._deleted) {
                        window.cleanupInterrupted = true;
                        return new Promise(() => {});
                    }
                    return put(doc, ...args);
                };
                const bulk = db.bulkDocs.bind(db);
                db.bulkDocs = (docs, ...args) => {
                    if (Array.isArray(docs) && docs.some(d => d._id === interruptId && d._deleted)) {
                        window.cleanupInterrupted = true;
                        return new Promise(() => {});
                    }
                    return bulk(docs, ...args);
                };
            }""", interrupt_id)
            page.locator("#timer-stop-btn").click()
            page.wait_for_function("window.cleanupInterrupted === true")
            read = """async () => {
                const {getDb} = await import('/js/storage.js');
                const docs = (await getDb().allDocs({include_docs:true})).rows.map(row => row.doc);
                return [docs.filter(d => d.docType === 'activity').map(d => [d._id, d.endDateTime]),
                    docs.some(d => d._id === 'task-source')];
            }"""
            activities, pending = page.evaluate(read)
            assert len(activities) == 1
            assert pending == (interrupt_id == "task-source")
            page.reload()
            expect(page.locator("#main-app")).to_be_visible()
            expect(page.locator("#timer-stop-btn")).to_be_visible()
            page.evaluate("""async () => {
                const manager = await import('/js/activities/manager.js');
                manager.resetActivityState();
                await manager.loadRunningActivity();
            }""")
            page.locator("#timer-stop-btn").click()
            expect(page.locator("#timer-display")).to_be_hidden()
            assert page.evaluate(read) == [activities, False]
        finally:
            context.close()
            browser.close()


@pytest.mark.parametrize("before_stop", ["same-tab", "reload", "legacy-timer"])
def test_stop_preserves_another_writers_backlog_edit(app_server, before_stop):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(p)
        try:
            task = dict(_id="task-source", id="task-source", docType="task", type="unscheduled",
                        description="Linked work", status="incomplete", priority="medium", estDuration=15)
            seed_and_enter_room(page, "source-edit", [activities_config(), task])
            start_timer_from_unscheduled_task(page, "task-source", "Linked work")
            page.evaluate("""async legacy => {
                const {getDb} = await import('/js/storage.js');
                const db = getDb();
                const task = await db.get('task-source');
                await db.put({...task, description: 'Edited elsewhere'});
                if (legacy) {
                    const timer = await db.get('config-running-activity');
                    delete timer.sourceTaskRevision;
                    await db.put(timer);
                }
            }""", before_stop == "legacy-timer")
            if before_stop != "same-tab":
                page.reload()
                expect(page.locator("#timer-stop-btn")).to_be_visible()
            result = page.evaluate("""async () => {
                const {handleStopTimer} = await import('/js/activities/handlers.js');
                return handleStopTimer();
            }""")
            read = """async () => {
                const {getDb} = await import('/js/storage.js');
                const docs = (await getDb().allDocs({include_docs: true})).rows.map(row => row.doc);
                return [docs.find(doc => doc._id === 'task-source')?.description,
                    docs.filter(doc => doc.docType === 'activity').map(doc => [doc._id, doc.endDateTime, doc.description]),
                    docs.some(doc => doc._id === 'config-running-activity')];
            }"""
            description, activities, running = page.evaluate(read)
            assert description == "Edited elsewhere"
            assert len(activities) == 1
            assert activities[0][2] == "Linked work"
            assert running and not result["success"]
            assert "keep" in result["reason"].lower()
            if before_stop == "same-tab":
                page.locator("#ok-custom-alert-modal").click()
            else:
                page.reload()
            if before_stop == "legacy-timer":
                expect(page.locator("#timer-stop-btn")).to_be_visible()
                page.evaluate("""async () => {
                    const manager = await import('/js/activities/manager.js');
                    manager.resetActivityState();
                    await manager.loadRunningActivity();
                }""")
            editor = page.locator("#timer-description")
            editor.fill("Corrected description")
            editor.press("Tab")
            expect(page.locator("#custom-alert-message")).to_contain_text("edit the saved activity")
            expect(editor).to_have_value("Linked work")
            page.locator("#ok-custom-alert-modal").click()
            page.locator("#timer-stop-btn").click()
            expect(page.locator("#timer-display")).to_be_hidden()
            page.reload()
            expect(page.locator("#main-app")).to_be_visible()
            assert page.evaluate(read) == [description, activities, False]
        finally:
            context.close()
            browser.close()


def test_correct_missing_timer_description_after_stop_and_reload(app_server):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(p)
        try:
            task = dict(_id="task-source", id="task-source", docType="task", type="unscheduled",
                        description="Linked work", status="incomplete", priority="medium", estDuration=15)
            seed_and_enter_room(page, "timer-correction", [activities_config(), task])
            start_timer_from_unscheduled_task(page, "task-source", "Linked work")
            activity_id = page.evaluate("""async () => {
                const db = (await import('/js/storage.js')).getDb();
                const timer = await db.get('config-running-activity');
                delete timer.description;
                await db.put(timer);
                return timer.activityId;
            }""")
            page.reload()
            stop = page.locator("#timer-stop-btn")
            stop.click()
            expect(page.locator("#custom-alert-message")).to_contain_text("description is required")
            read = """async () => {
                const db = (await import('/js/storage.js')).getDb();
                const docs = (await db.allDocs({include_docs: true})).rows.map(row => row.doc);
                return [docs.filter(doc => doc.docType === 'activity').map(doc => [doc._id, doc.description]),
                    docs.some(doc => doc._id === 'config-running-activity'),
                    docs.some(doc => doc._id === 'task-source')];
            }"""
            assert page.evaluate(read) == [[], True, True]
            page.reload()
            editor = page.locator("#timer-description")
            editor.fill("Recovered description")
            editor.press("Tab")
            stop.click(timeout=5000)
            expect(page.locator("#timer-display")).to_be_hidden()
            page.reload()
            expect(page.locator("#main-app")).to_be_visible()
            assert page.evaluate(read) == [[[activity_id, "Recovered description"]], False, False]
        finally:
            context.close()
            browser.close()
