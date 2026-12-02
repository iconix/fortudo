from playwright.sync_api import sync_playwright

from tests.e2e.helpers import activities_config, launch_e2e_page, seed_and_enter_room


def test_queued_timer_edit_at_midnight(app_server):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(p, context_options={"timezone_id": "UTC"})
        try:
            page.clock.install(time="2026-12-01T23:59:00Z")
            page.clock.pause_at("2026-12-01T23:59:50Z")
            seed_and_enter_room(
                page,
                "midnight-two-edits",
                [
                    activities_config(),
                    {
                        "_id": "config-running-activity",
                        "id": "config-running-activity",
                        "docType": "config",
                        "activityId": "activity-current",
                        "description": "Original",
                        "startDateTime": "2026-12-01T23:00:00.000Z",
                    },
                ],
            )
            page.locator("#activity").evaluate("(el) => el.click()")
            assert page.locator("#timer-description").input_value() == "Original"
            page.evaluate("""async () => {
                const db = (await import('/js/storage.js')).getDb();
                const put = db.put.bind(db);
                db.put = async (doc, ...args) => {
                    if (doc._id === 'config-running-activity' && doc.description === 'Corrected') {
                        db.put = put;
                        await new Promise(resolve => { window.releaseWrite = resolve; });
                    }
                    return put(doc, ...args);
                };
            }""")
            desc = page.locator("#timer-description")
            desc.fill("Corrected")
            desc.press("Tab")
            page.wait_for_function('typeof window.releaseWrite === "function"')
            start = page.locator("#timer-start-time")
            start.fill("23:15")
            start.press("Tab")
            page.clock.fast_forward(11_000)
            page.clock.resume()
            page.evaluate("window.releaseWrite()")
            page.wait_for_function("""async () => {
                const { getRunningActivity } = await import('/js/activities/manager.js');
                return !getRunningActivity();
            }""")
            saved = page.evaluate("""async () => {
                const db = (await import('/js/storage.js')).getDb();
                const { rows } = await db.allDocs({ include_docs: true });
                return rows.map(row => row.doc).filter(doc => doc.docType === 'activity')
                    .map(doc => [doc.description, doc.startDateTime, doc.endDateTime, doc.duration]);
            }""")
            assert saved == [
                ["Corrected", "2026-12-01T23:15:00.000Z", "2026-12-02T00:00:00.000Z", 45]
            ]
        finally:
            context.close()
            browser.close()
