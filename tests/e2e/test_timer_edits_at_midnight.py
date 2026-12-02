import pytest
from playwright.sync_api import expect, sync_playwright

from tests.e2e.helpers import activities_config, launch_e2e_page, seed_and_enter_room


@pytest.mark.parametrize("midnights_crossed", [1, 2, 4])
@pytest.mark.parametrize("interrupt", [False, True], ids=["saved", "interrupted"])
def test_queued_timer_edit_at_midnight(app_server, interrupt, midnights_crossed):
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
            page.evaluate(
                """async interrupt => {
                const db = (await import('/js/storage.js')).getDb();
                const put = db.put.bind(db);
                db.put = async (doc, ...args) => {
                    if (doc._id === 'config-running-activity' && doc.description === 'Corrected') {
                        db.put = put;
                        await new Promise(resolve => { window.releaseWrite = resolve; });
                        if (interrupt) throw new Error("Interrupted config write");
                    }
                    return put(doc, ...args);
                };
            }""",
                interrupt,
            )
            desc = page.locator("#timer-description")
            desc.fill("Corrected")
            desc.press("Tab")
            page.wait_for_function('typeof window.releaseWrite === "function"')
            start = page.locator("#timer-start-time")
            start.fill("23:15")
            start.press("Tab")
            page.clock.fast_forward((midnights_crossed - 1) * 86_400_000 + 11_000)
            page.clock.resume()
            page.evaluate("window.releaseWrite()")
            if interrupt:
                expect(
                    page.get_by_text("Could not save your timer edits. Please enter them again.")
                ).to_be_visible()
                assert desc.input_value() == "Original"
                assert start.input_value() == "23:00"
                stored = page.evaluate("""async () => {
                    const db = (await import('/js/storage.js')).getDb();
                    const { rows } = await db.allDocs({ include_docs: true });
                    const timer = await db.get('config-running-activity');
                    return [timer.description, timer.startDateTime,
                            rows.filter(row => row.doc.docType === 'activity').length];
                }""")
                assert stored == ["Original", "2026-12-01T23:00:00.000Z", 0]
                page.locator("#ok-custom-alert-modal").click()
                desc.fill("Corrected")
                desc.press("Tab")
                start.fill("23:15")
                start.press("Tab")
                page.locator("#timer-stop-btn").click()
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
