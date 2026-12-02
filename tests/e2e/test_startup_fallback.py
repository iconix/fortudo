"""The HTML shell remains usable when the JavaScript app cannot load."""

import pytest
from playwright.sync_api import expect, sync_playwright

from tests.e2e.helpers import BASE_URL, REPO_ROOT, launch_e2e_page, seed_and_enter_room


@pytest.mark.parametrize("failure", ["app", "dependency"])
@pytest.mark.parametrize("helper", ["early", "late", "missing"])
def test_failed_boot_can_reload_without_losing_local_data(app_server, failure, helper):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(
            p, viewport={"width": 390, "height": 844},
            context_options={"service_workers": "block"},
        )
        try:
            page.route("**/js/config.js", lambda route: route.fulfill(
                content_type="application/javascript", body="export const COUCHDB_URL = null;"
            ))
            seed_and_enter_room(page, "fallback-room")
            page.locator("#unscheduled + span").click()
            description = page.locator('#task-form input[name="description"]')
            description.fill("Preserved task")
            page.locator('#task-form input[name="est-duration-minutes"]').fill("15")
            page.locator('#task-form button[type="submit"]').click()
            saved_task = page.locator("#unscheduled-task-list .task-card").filter(has_text="Preserved task")
            expect(saved_task).to_be_visible()
            task_id = saved_task.get_attribute("data-task-id")
            assert task_id
            description.fill("Preserved draft")
            path = "utils.js" if failure == "dependency" else "app.js"
            held = []
            if helper == "early":
                page.add_init_script("""window.guardLoaded = new Promise(resolve => {
                    document.addEventListener('load', event => {
                        if (event.target.src?.endsWith('/js/startup-fallback.js')) resolve();
                    }, true);
                });""")
                page.route(f"**/js/{path}", lambda route: held.append(route))
            else:
                page.route(f"**/js/{path}", lambda route: route.abort("connectionreset"))
            if helper == "missing":
                page.route("**/js/startup-fallback.js", lambda route: route.abort("connectionreset"))
            elif helper == "late":
                page.route("**/js/startup-fallback.js", lambda route: held.append(route), times=1)
            url = BASE_URL + "/?startup-example=preserve"
            fallback = page.locator("#startup-fallback")
            if helper == "late":
                with page.expect_event("requestfailed", predicate=lambda req: req.url.endswith("/" + path)):
                    page.goto(url, wait_until="commit")
                expect(fallback).to_be_visible()
                held[0].continue_()
            elif helper == "early":
                with page.expect_request(f"**/js/{path}"):
                    page.goto(url, wait_until="commit")
                page.evaluate("window.guardLoaded")
                held[0].abort("connectionreset")
            else:
                page.goto(url)
            page.wait_for_load_state("load")
            expect(fallback).to_be_visible()
            if helper != "missing":
                expect(fallback).to_contain_text("Fortudo couldn’t load")
                expect(fallback).to_have_attribute("data-visible", "true")
            expect(fallback.get_by_role("link", name="Reload", exact=True)).to_be_visible()
            if failure == "app" and helper == "late":
                directory = REPO_ROOT / "test_screenshots"
                directory.mkdir(exist_ok=True)
                page.screenshot(path=str(directory / "startup-fallback-mobile.png"))
            page.unroute(f"**/js/{path}")
            with page.expect_navigation():
                fallback.get_by_role("link", name="Reload", exact=True).click()
            expect(description).to_have_value("Preserved draft")
            expect(saved_task).to_have_count(1)
            expect(saved_task).to_have_attribute("data-task-id", task_id)
            expect(fallback).to_have_count(0)
            assert page.url == url
        finally:
            context.close()
            browser.close()


def test_static_fallback_works_without_javascript(app_server):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(p, context_options={"java_script_enabled": False})
        try:
            page.goto(BASE_URL)
            expect(page.locator("#startup-fallback")).to_be_visible()
            expect(page.get_by_text("Enable JavaScript to use Fortudo.", exact=True)).to_be_visible()
            expect(page.get_by_role("link", name="Reload", exact=True)).to_be_visible()
        finally:
            context.close()
            browser.close()


@pytest.mark.parametrize("helper_available", [True, False])
def test_loading_reveal_waits_500ms_even_without_helper(app_server, helper_available):
    with sync_playwright() as p:
        browser, context, page = launch_e2e_page(p, context_options={"service_workers": "block"})
        pending = []
        try:
            page.route("**/js/app.js", lambda route: pending.append(route))
            if not helper_available:
                page.route("**/js/startup-fallback.js", lambda route: route.abort("connectionreset"))
            page.goto(BASE_URL, wait_until="commit")
            fallback = page.locator("#startup-fallback")
            fallback.wait_for(state="attached")
            # Control the CSS animation timeline so the threshold is deterministic,
            # rather than depending on machine speed or JavaScript's timer clock.
            fallback.evaluate("node => { const a = node.getAnimations()[0]; a.pause(); a.currentTime = 0; }")
            expect(fallback).to_be_hidden()
            fallback.evaluate("node => { node.getAnimations()[0].currentTime = 499; }")
            expect(fallback).to_be_hidden()
            fallback.evaluate("node => { node.getAnimations()[0].currentTime = 501; }")
            expect(fallback).to_be_visible()
            expect(fallback.get_by_role("link", name="Reload", exact=True)).to_be_visible()
        finally:
            for route in pending:
                route.abort()
            context.close()
            browser.close()
