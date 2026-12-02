import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.e2e_helpers import (
    add_activity,
    add_active_scheduled_task,
    add_category_via_settings,
    arm_unscheduled_delete_confirm,
    assert_activity_data_issue_badge,
    assert_phase5_insights_view,
    assert_insights_rerender_preserves_vertical_scroll,
    assert_migrated_task_docs,
    assert_non_task_docs_remain,
    assert_running_timer_id_reused_by_stopped_activity,
    assert_selected_trend_day_visible,
    assert_trend_day_selection_scopes_details,
    assert_trend_strip_scrollbar_hidden_and_scrollable,
    build_phase3_taxonomy_config_doc,
    build_relative_day_activity_doc,
    clear_all_tasks_via_ui,
    complete_scheduled_task_via_ui,
    configure_demo_logging,
    compute_storage_room_code,
    delete_unscheduled_task_via_ui,
    demo_note,
    demo_step,
    ensure_activity_doc_present,
    fill_locator_value,
    filter_runtime_errors,
    get_running_activity_config,
    get_relative_browser_time,
    get_hostname_from_url,
    install_local_pouchdb_route,
    get_unscheduled_delete_state,
    is_expected_sync_response_error,
    is_preview_host,
    open_scheduled_edit_form,
    queue_activity_smoke_failure,
    request_manual_sync,
    start_activity_timer,
    start_timer_from_unscheduled_task,
    stop_activity_timer,
    supports_activity_smoke_failure_host,
    summarize_docs,
    task_form_input_selector,
    wait_for_task_doc,
    wait_for_activity_doc,
    wait_for_running_activity_config,
    wait_for_running_timer_ui,
    wait_for_input_value,
    wait_for_activity_row_text,
    wait_for_activity_failure_alert,
    wait_for_demo_start,
    wait_for_room_code,
    wait_for_text_in_locator,
)
from scripts.preview_smoke.cli import build_launch_options, parse_cli_args
from scripts.preview_smoke.remote import (
    build_couchdb_request_parts,
    build_remote_db_name,
    create_remote_database,
    extract_couchdb_url,
    fetch_remote_docs,
    put_remote_docs,
)
from scripts.preview_smoke.scenarios import (
    create_run_scoped_prefix,
    create_scenario_rooms,
    derive_smoke_room_prefix,
    run_phase5_insights_smoke,
)


class ComputeStorageRoomCodeTests(unittest.TestCase):
    def test_preview_hosts_are_prefixed(self):
        self.assertEqual(
            compute_storage_room_code("fortudo--pr53-activities-phase2.web.app", "room-a"),
            "preview-room-a",
        )

    def test_non_preview_hosts_are_unchanged(self):
        self.assertEqual(compute_storage_room_code("fortudo.app", "room-a"), "room-a")

    def test_build_remote_db_name_uses_preview_storage_room_code(self):
        self.assertEqual(
            build_remote_db_name("fortudo--pr53-activities-phase2.web.app", "room-a"),
            "fortudo-preview-room-a",
        )


class CouchDbHelpersTests(unittest.TestCase):
    def test_extract_couchdb_url_reads_string_value(self):
        config_text = "export const COUCHDB_URL = 'https://user:pass@example.cloudant.com';"

        self.assertEqual(
            extract_couchdb_url(config_text),
            "https://user:pass@example.cloudant.com",
        )

    def test_extract_couchdb_url_handles_null(self):
        self.assertIsNone(extract_couchdb_url("export const COUCHDB_URL = null;"))

    def test_build_couchdb_request_parts_strips_userinfo_from_base_url(self):
        base_url, headers = build_couchdb_request_parts(
            "https://user:pass@example.cloudant.com"
        )

        self.assertEqual(base_url, "https://example.cloudant.com")
        self.assertIn("Authorization", headers)

    @patch("scripts.preview_smoke.remote.urlopen")
    def test_create_remote_database_uses_an_authenticated_put(self, mock_urlopen):
        create_remote_database(
            "https://user:pass@example.cloudant.com",
            "fortudo-preview-smoke-alpha",
        )

        request = mock_urlopen.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://example.cloudant.com/fortudo-preview-smoke-alpha",
        )
        self.assertEqual(request.get_method(), "PUT")
        self.assertIn("Authorization", request.headers)

    @patch("scripts.preview_smoke.remote.urlopen")
    def test_put_remote_docs_uses_bulk_docs_without_exposing_credentials(self, mock_urlopen):
        mock_response = mock_urlopen.return_value.__enter__.return_value
        mock_response.read.return_value = b'[{"id":"task-1","ok":true,"rev":"1-a"}]'

        put_remote_docs(
            "https://user:pass@example.cloudant.com",
            "fortudo-preview-smoke-alpha",
            [{"_id": "task-1", "docType": "task"}],
        )

        request = mock_urlopen.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://example.cloudant.com/fortudo-preview-smoke-alpha/_bulk_docs",
        )
        self.assertEqual(request.get_method(), "POST")
        self.assertNotIn("user", request.full_url)
        self.assertNotIn("pass", request.full_url)

    @patch("scripts.preview_smoke.remote.urlopen")
    def test_fetch_remote_docs_reads_all_docs(self, mock_urlopen):
        mock_response = mock_urlopen.return_value.__enter__.return_value
        mock_response.read.return_value = (
            b'{"rows":[{"doc":{"_id":"task-1","docType":"task","description":"Synced"}}]}'
        )

        docs = fetch_remote_docs(
            "https://user:pass@example.cloudant.com",
            "fortudo-preview-smoke-alpha",
        )

        self.assertEqual(docs, [{"_id": "task-1", "docType": "task", "description": "Synced"}])
        request = mock_urlopen.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://example.cloudant.com/fortudo-preview-smoke-alpha/_all_docs?include_docs=true",
        )
        self.assertEqual(request.get_method(), "GET")

    @patch("scripts.preview_smoke.remote.urlopen")
    def test_fetch_remote_docs_can_request_conflict_metadata(self, mock_urlopen):
        mock_response = mock_urlopen.return_value.__enter__.return_value
        mock_response.read.return_value = b'{"rows":[]}'

        fetch_remote_docs(
            "https://user:pass@example.cloudant.com",
            "fortudo-preview-smoke-alpha",
            include_conflicts=True,
        )

        request = mock_urlopen.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://example.cloudant.com/fortudo-preview-smoke-alpha/"
            "_all_docs?include_docs=true&conflicts=true",
        )


class SummarizeDocsTests(unittest.TestCase):
    def test_groups_task_legacy_and_non_task_docs(self):
        summary = summarize_docs(
            [
                {"_id": "task-1", "docType": "task", "description": "Task 1"},
                {"_id": "sched-legacy", "type": "scheduled", "description": "Legacy scheduled"},
                {"_id": "activity-1", "docType": "activity", "note": "keep"},
                {"_id": "config-1", "docType": "config", "value": 1},
                {"_id": "misc-1", "kind": "other"},
            ]
        )

        self.assertEqual([doc["id"] for doc in summary["tasks"]], ["task-1"])
        self.assertEqual([doc["id"] for doc in summary["legacy_tasks"]], ["sched-legacy"])
        self.assertEqual([doc["id"] for doc in summary["activities"]], ["activity-1"])
        self.assertEqual([doc["id"] for doc in summary["configs"]], ["config-1"])
        self.assertEqual([doc["id"] for doc in summary["other_docs"]], ["misc-1"])


class SnapshotAssertionTests(unittest.TestCase):
    def test_assert_migrated_task_docs_accepts_fully_migrated_snapshot(self):
        summary = summarize_docs(
            [
                {"_id": "sched-legacy", "docType": "task", "description": "Migrated scheduled"},
                {"_id": "unsched-legacy", "docType": "task", "description": "Migrated unscheduled"},
            ]
        )

        assert_migrated_task_docs(summary, ["sched-legacy", "unsched-legacy"])

    def test_assert_migrated_task_docs_rejects_remaining_legacy_docs(self):
        summary = summarize_docs(
            [
                {"_id": "sched-legacy", "type": "scheduled", "description": "Legacy scheduled"},
                {"_id": "unsched-legacy", "docType": "task", "description": "Migrated unscheduled"},
            ]
        )

        with self.assertRaisesRegex(ValueError, "legacy task docs remain"):
            assert_migrated_task_docs(summary, ["sched-legacy", "unsched-legacy"])

    def test_assert_non_task_docs_remain_accepts_isolated_snapshot(self):
        summary = summarize_docs(
            [
                {"_id": "activity-smoke", "docType": "activity", "note": "keep me"},
                {"_id": "config-categories", "docType": "config", "categories": []},
            ]
        )

        assert_non_task_docs_remain(
            summary,
            {
                "activity_id": "activity-smoke",
                "config_id": "config-categories",
            },
        )

    def test_assert_non_task_docs_remain_rejects_leaked_tasks(self):
        summary = summarize_docs(
            [
                {"_id": "task-1", "docType": "task", "description": "should not exist"},
                {"_id": "activity-smoke", "docType": "activity", "note": "keep me"},
                {"_id": "config-categories", "docType": "config", "categories": []},
            ]
        )

        with self.assertRaisesRegex(ValueError, "unexpected task docs remain"):
            assert_non_task_docs_remain(
                summary,
                {
                    "activity_id": "activity-smoke",
                    "config_id": "config-categories",
                },
            )

    def test_filter_runtime_errors_ignores_expected_sync_abort_noise(self):
        filtered_console_errors, filtered_request_failures, filtered_response_errors = (
            filter_runtime_errors(
                [
                    "[sync-manager.js:91] Sync error: n",
                    "Failed to load resource: the server responded with a status of 404 ()",
                ],
                [
                    "GET https://example.cloudant.com/fortudo-preview-alpha/ net::ERR_ABORTED",
                ],
                [],
            )
        )

        self.assertEqual(filtered_console_errors, [])
        self.assertEqual(filtered_request_failures, [])
        self.assertEqual(filtered_response_errors, [])

    def test_filter_runtime_errors_ignores_expected_sync_response_noise(self):
        filtered_console_errors, filtered_request_failures, filtered_response_errors = (
            filter_runtime_errors(
                [
                    "Failed to load resource: the server responded with a status of 404 ()",
                    "Failed to load resource: the server responded with a status of 412 ()",
                ],
                [],
                [
                    (404, "GET", "https://example.cloudant.com/fortudo-preview-alpha/"),
                    (412, "PUT", "https://example.cloudant.com/fortudo-preview-alpha/"),
                ],
            )
        )

        self.assertEqual(filtered_console_errors, [])
        self.assertEqual(filtered_request_failures, [])
        self.assertEqual(filtered_response_errors, [])

    def test_filter_runtime_errors_keeps_non_abort_failures(self):
        filtered_console_errors, filtered_request_failures, filtered_response_errors = (
            filter_runtime_errors(
                ["[sync-manager.js:91] Sync error: n"],
                ["GET https://example.cloudant.com/fortudo-preview-alpha/ 403 Forbidden"],
                [],
            )
        )

        self.assertEqual(filtered_console_errors, ["[sync-manager.js:91] Sync error: n"])
        self.assertEqual(
            filtered_request_failures,
            ["GET https://example.cloudant.com/fortudo-preview-alpha/ 403 Forbidden"],
        )
        self.assertEqual(filtered_response_errors, [])

    def test_filter_runtime_errors_ignores_expected_smoke_forced_auto_log_failure(self):
        filtered_console_errors, filtered_request_failures, filtered_response_errors = (
            filter_runtime_errors(
                [
                    "[💪🏾 ERROR] [app-coordinator.js:78] Failed to auto-log completed task as activity: Error: Smoke forced activity auto-log failure."
                ],
                [],
                [],
            )
        )

        self.assertEqual(filtered_console_errors, [])
        self.assertEqual(filtered_request_failures, [])
        self.assertEqual(filtered_response_errors, [])

    def test_expected_sync_response_error_accepts_known_cloudant_noise(self):
        self.assertTrue(
            is_expected_sync_response_error(
                (404, "GET", "https://example.cloudant.com/fortudo-preview-alpha/")
            )
        )
        self.assertTrue(
            is_expected_sync_response_error(
                (
                    404,
                    "GET",
                    "https://example.cloudant.com/fortudo-preview-alpha/_local/checkpoint",
                )
            )
        )
        self.assertTrue(
            is_expected_sync_response_error(
                (412, "PUT", "https://example.cloudant.com/fortudo-preview-alpha/")
            )
        )

    def test_expected_sync_response_error_rejects_unexpected_responses(self):
        self.assertFalse(
            is_expected_sync_response_error(
                (412, "PUT", "https://example.cloudant.com/js/app.js")
            )
        )
        self.assertFalse(
            is_expected_sync_response_error(
                (403, "GET", "https://example.cloudant.com/fortudo-preview-alpha/")
            )
        )


class CliHelpersTests(unittest.TestCase):
    def setUp(self):
        configure_demo_logging(enabled=False)

    @patch("scripts.e2e_helpers.time.strftime")
    def test_demo_step_prints_timestamped_message_and_waits(self, mock_strftime):
        mock_strftime.return_value = "14:37:12"

        page = FakePage({})
        messages = []
        configure_demo_logging(enabled=True)
        with patch("builtins.print", messages.append):
            demo_step(page, "checking activities room flows", 900)

        self.assertEqual(messages, ["[demo 14:37:12] checking activities room flows"])
        self.assertEqual(page.waits, [900])

    @patch("scripts.e2e_helpers.time.strftime")
    def test_demo_step_skips_logging_when_pause_is_zero(self, mock_strftime):
        page = FakePage({})
        messages = []
        with patch("builtins.print", messages.append):
            demo_step(page, "should not print", 0)

        self.assertEqual(messages, [])
        self.assertEqual(page.waits, [])
        mock_strftime.assert_not_called()

    @patch("scripts.e2e_helpers.time.strftime")
    def test_demo_note_prints_timestamped_message(self, mock_strftime):
        mock_strftime.return_value = "14:40:03"
        messages = []
        configure_demo_logging(enabled=True)

        with patch("builtins.print", messages.append):
            demo_note("activities: timer restored after reload")

        self.assertEqual(messages, ["[demo 14:40:03] activities: timer restored after reload"])

    @patch("scripts.e2e_helpers.time.strftime")
    def test_demo_note_skips_logging_when_demo_mode_is_disabled(self, mock_strftime):
        messages = []

        with patch("builtins.print", messages.append):
            demo_note("activities: should stay quiet")

        self.assertEqual(messages, [])
        mock_strftime.assert_not_called()

    def test_activity_smoke_failure_hosts_allow_preview_and_local_only(self):
        self.assertTrue(supports_activity_smoke_failure_host("127.0.0.1"))
        self.assertTrue(supports_activity_smoke_failure_host("localhost"))
        self.assertTrue(supports_activity_smoke_failure_host("fortudo--pr53.web.app"))
        self.assertFalse(supports_activity_smoke_failure_host("fortudo.web.app"))

    def test_parse_cli_args_defaults_to_visible_chrome(self):
        parsed = parse_cli_args(["https://example.test"])

        self.assertFalse(parsed["help"])
        self.assertFalse(parsed["keep_open"])
        self.assertFalse(parsed["headless"])
        self.assertEqual(parsed["channel"], "chrome")
        self.assertEqual(parsed["preview_url"], "https://example.test")

    def test_parse_cli_args_honors_flags(self):
        parsed = parse_cli_args(
            ["--headless", "--keep-open", "--channel", "chromium", "https://example.test"]
        )

        self.assertTrue(parsed["keep_open"])
        self.assertTrue(parsed["headless"])
        self.assertEqual(parsed["channel"], "chromium")

    def test_parse_cli_args_demo_mode_sets_visible_demo_defaults(self):
        parsed = parse_cli_args(["--demo", "https://example.test"])

        self.assertTrue(parsed["demo"])
        self.assertTrue(parsed["keep_open"])
        self.assertFalse(parsed["headless"])
        self.assertEqual(parsed["slow_mo_ms"], 600)
        self.assertEqual(parsed["step_pause_ms"], 900)

    def test_parse_cli_args_demo_mode_allows_overrides(self):
        parsed = parse_cli_args(
            ["--demo", "--slow-ms", "1200", "--step-pause-ms", "1500", "https://example.test"]
        )

        self.assertEqual(parsed["slow_mo_ms"], 1200)
        self.assertEqual(parsed["step_pause_ms"], 1500)

    def test_build_launch_options_adds_demo_slow_mo_for_visible_chrome(self):
        launch_options = build_launch_options(headless=False, channel="chrome", slow_mo_ms=600)

        self.assertEqual(
            launch_options,
            {"headless": False, "channel": "chrome", "slow_mo": 600},
        )

    def test_build_launch_options_omits_channel_for_plain_chromium(self):
        launch_options = build_launch_options(headless=True, channel="chromium", slow_mo_ms=0)

        self.assertEqual(launch_options, {"headless": True})

    def test_install_local_pouchdb_route_fulfills_cdn_from_node_modules(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            repo_root = Path(temp_dir)
            pouchdb_path = repo_root / "node_modules" / "pouchdb" / "dist" / "pouchdb.min.js"
            pouchdb_path.parent.mkdir(parents=True)
            pouchdb_path.write_text("window.PouchDB = function PouchDB() {};", encoding="utf-8")
            context = FakeBrowserContext()

            installed = install_local_pouchdb_route(context, repo_root=repo_root)

            self.assertTrue(installed)
            self.assertEqual(
                context.routes[0][0],
                "https://cdn.jsdelivr.net/npm/pouchdb@9.0.0/dist/pouchdb.min.js",
            )
            route = FakeRoute()
            context.routes[0][1](route)
            self.assertEqual(route.fulfill_kwargs["status"], 200)
            self.assertEqual(route.fulfill_kwargs["content_type"], "application/javascript")
            self.assertIn("window.PouchDB", route.fulfill_kwargs["body"])

    def test_wait_for_demo_start_prompts_in_visible_demo_mode(self):
        prompts = []
        messages = []

        wait_for_demo_start(
            demo=True,
            headless=False,
            input_fn=lambda prompt: prompts.append(prompt) or "",
            output_fn=messages.append,
        )

        self.assertEqual(messages, ["[demo] Preview loaded. Press Enter to start the smoke..."])
        self.assertEqual(prompts, [""])

    def test_wait_for_demo_start_skips_prompt_outside_visible_demo_mode(self):
        prompts = []
        messages = []

        wait_for_demo_start(
            demo=False,
            headless=False,
            input_fn=lambda prompt: prompts.append(prompt) or "",
            output_fn=messages.append,
        )
        wait_for_demo_start(
            demo=True,
            headless=True,
            input_fn=lambda prompt: prompts.append(prompt) or "",
            output_fn=messages.append,
        )

        self.assertEqual(messages, [])
        self.assertEqual(prompts, [])

    def test_hostname_and_room_prefix_helpers(self):
        hostname = get_hostname_from_url("https://fortudo--pr53-activities-phase2-x.web.app")
        self.assertEqual(hostname, "fortudo--pr53-activities-phase2-x.web.app")
        self.assertTrue(is_preview_host(hostname))
        self.assertEqual(
            derive_smoke_room_prefix(hostname),
            "pr53-activities-phase2-x",
        )

        rooms = create_scenario_rooms("preview-pr53-smoke")
        self.assertEqual(
            rooms,
            {
                "alpha": "preview-pr53-smoke-alpha",
                "legacy": "preview-pr53-smoke-legacy",
                "beta": "preview-pr53-smoke-beta",
                "taxonomy": "preview-pr53-smoke-taxonomy",
                "activities": "preview-pr53-smoke-activities",
            },
        )

        scoped = create_run_scoped_prefix(hostname)
        self.assertEqual(scoped, "pr53-activities-phase2-x-smoke")

    def test_non_preview_hosts_keep_unique_scoped_prefixes(self):
        scoped = create_run_scoped_prefix("127.0.0.1")
        self.assertTrue(scoped.startswith("smoke-"))

    def test_task_form_input_selector_scopes_to_add_task_form(self):
        self.assertEqual(
            task_form_input_selector("description"),
            '#task-form input[name="description"]',
        )

    def test_build_phase3_taxonomy_config_doc_seeds_group_and_child_records(self):
        config = build_phase3_taxonomy_config_doc()

        self.assertEqual(config["id"], "config-categories")
        self.assertEqual(config["schemaVersion"], "3.5")
        self.assertEqual(
            [group["key"] for group in config["groups"]],
            ["work", "family", "break"],
        )
        self.assertEqual(config["groups"][1]["colorFamily"], "gray")
        self.assertEqual(
            [category["key"] for category in config["categories"]],
            ["work/project", "work/comms", "work/meeting"],
        )
        self.assertTrue(all(category["isLinkedToGroupFamily"] for category in config["categories"]))


class FakeLocator:
    def __init__(
        self,
        *,
        visible: bool = True,
        count: int = 1,
        classes: str | None = None,
        attributes: dict[str, str] | None = None,
        text_values: list[str] | None = None,
    ):
        self.visible = visible
        self._count = count
        self.classes = classes or ""
        self.attributes = dict(attributes or {})
        self.text_values = list(text_values or [])
        self.wait_failures_before_visible = 0
        self.wait_failures_before_hidden = 0
        self.fill_failures_before_sticks = 0
        self.scroll_failures_before_success = 0
        self.clicks = 0
        self.scrolls = 0
        self.wait_calls = 0
        self.evaluate_calls = 0
        self.value = ""
        self.first = self

    def count(self):
        return self._count

    def is_visible(self):
        return self.visible

    def is_hidden(self):
        return not self.visible

    def wait_for(self, *, state, timeout):
        self.wait_calls += 1
        if state == "visible":
            if self.wait_failures_before_visible > 0:
                self.wait_failures_before_visible -= 1
                raise TimeoutError(f"not visible within {timeout}")
            self.visible = True
            return
        if state == "hidden":
            if self.wait_failures_before_hidden > 0:
                self.wait_failures_before_hidden -= 1
                raise TimeoutError(f"not hidden within {timeout}")
            self.visible = False
            return
        raise AssertionError(f"unexpected wait state {state}")

    def scroll_into_view_if_needed(self):
        if self.scroll_failures_before_success > 0:
            self.scroll_failures_before_success -= 1
            raise RuntimeError("Element is not attached to the DOM")
        self.scrolls += 1

    def click(self, **_kwargs):
        self.clicks += 1

    def evaluate(self, _script):
        self.evaluate_calls += 1
        self.clicks += 1

    def fill(self, value):
        if self.fill_failures_before_sticks > 0:
            self.fill_failures_before_sticks -= 1
            self.value = ""
            return
        self.value = value

    def select_option(self, value):
        self.value = value

    def input_value(self):
        return self.value

    def get_attribute(self, name):
        if name == "class":
            return self.classes
        return self.attributes.get(name)

    def text_content(self):
        if self.text_values:
            if len(self.text_values) > 1:
                return self.text_values.pop(0)
            return self.text_values[0]
        return ""


class FakeRoute:
    def __init__(self):
        self.fulfill_kwargs = None

    def fulfill(self, **kwargs):
        self.fulfill_kwargs = kwargs


class FakeBrowserContext:
    def __init__(self):
        self.routes = []

    def route(self, pattern, handler):
        self.routes.append((pattern, handler))


class FakePage:
    def __init__(self, locators, *, url="https://fortudo--pr53.web.app"):
        self._locators = locators
        self.url = url
        self.waits = []
        self.evaluations = []

    def locator(self, selector):
        locator = self._locators.get(selector)
        if locator is None:
            raise AssertionError(f"unexpected selector {selector}")
        return locator

    def wait_for_timeout(self, timeout_ms):
        self.waits.append(timeout_ms)

    def reload(self, *, wait_until):
        self.evaluations.append(("reload", wait_until))

    def evaluate(self, script, payload=None):
        self.evaluations.append((script, payload))


class DeleteStatePage(FakePage):
    def __init__(self, task_id):
        self.task_id = task_id
        self.state = "idle"
        self.queued_state_reads = []
        self.button = FakeLocator(classes="btn-delete-unscheduled text-gray-400")
        self.icon = FakeLocator(classes="fa-regular fa-trash-can")
        self.card = FakeLocator()
        super().__init__({})

    def evaluate(self, script, payload=None):
        self.evaluations.append((script, payload))
        if payload == self.task_id and "btn-delete-unscheduled" in script:
            if self.queued_state_reads:
                self.state = self.queued_state_reads.pop(0)
            return self.state
        return None

    def locator(self, selector):
        task_selector = f'.task-card[data-task-id="{self.task_id}"]'
        if selector == task_selector:
            self.card._count = 0 if self.state == "deleted" else 1
            return self.card
        if selector == f"{task_selector} .unscheduled-task-actions-menu":
            return FakeLocator()
        if selector == f"{task_selector} .btn-delete-unscheduled":
            self.button.classes = (
                "btn-delete-unscheduled text-rose-400"
                if self.state == "confirming"
                else "btn-delete-unscheduled text-gray-400"
            )
            return self.button
        if selector == f"{task_selector} .btn-delete-unscheduled i":
            self.icon.classes = (
                "fa-regular fa-check-circle"
                if self.state == "confirming"
                else "fa-regular fa-trash-can"
            )
            return self.icon
        raise AssertionError(f"unexpected selector {selector}")


class PreviewWaitHelperTests(unittest.TestCase):
    def test_queue_activity_smoke_failure_rejects_unsupported_hosts(self):
        page = FakePage({}, url="https://fortudo.web.app")

        with self.assertRaisesRegex(ValueError, "preview or local host"):
            queue_activity_smoke_failure(page, "manual-add", 1)

    def test_queue_activity_smoke_failure_writes_local_storage_payload(self):
        page = FakePage({})

        queue_activity_smoke_failure(page, "manual-add", 2)

        self.assertEqual(len(page.evaluations), 1)
        _script, payload = page.evaluations[0]
        self.assertEqual(payload["failureKind"], "manual-add")
        self.assertEqual(payload["count"], 2)

    def test_request_manual_sync_clicks_indicator_when_present(self):
        indicator = FakeLocator()
        page = FakePage({"#sync-status-indicator": indicator})

        request_manual_sync(page)

        self.assertEqual(indicator.clicks, 1)

    def test_add_activity_uses_activity_mode_and_shared_duration_inputs(self):
        activity_radio = FakeLocator()
        description = FakeLocator()
        start_time = FakeLocator()
        duration_hours = FakeLocator()
        duration_minutes = FakeLocator()
        submit_button = FakeLocator()
        page = FakePage(
            {
                "#activity": activity_radio,
                task_form_input_selector("description"): description,
                task_form_input_selector("start-time"): start_time,
                task_form_input_selector("duration-hours"): duration_hours,
                task_form_input_selector("duration-minutes"): duration_minutes,
                "#task-form button[type='submit']": submit_button,
            }
        )
        activity_radio.check = lambda: setattr(activity_radio, "value", "checked")

        add_activity(page, "Playwright activity", "13:00", 90)

        self.assertEqual(activity_radio.value, "checked")
        self.assertEqual(description.value, "Playwright activity")
        self.assertEqual(start_time.value, "13:00")
        self.assertEqual(duration_hours.value, "1")
        self.assertEqual(duration_minutes.value, "30")
        self.assertEqual(submit_button.clicks, 1)

    def test_add_unscheduled_task_can_set_category(self):
        from scripts.e2e_helpers import add_unscheduled_task

        unscheduled_radio = FakeLocator()
        description = FakeLocator()
        priority = FakeLocator()
        duration_hours = FakeLocator()
        duration_minutes = FakeLocator()
        category = FakeLocator()
        submit_button = FakeLocator()
        page = FakePage(
            {
                "#unscheduled": unscheduled_radio,
                task_form_input_selector("description"): description,
                'input[name="priority"][value="medium"]': priority,
                task_form_input_selector("est-duration-hours"): duration_hours,
                task_form_input_selector("est-duration-minutes"): duration_minutes,
                "#category-select": category,
                "#task-form button[type='submit']": submit_button,
                "#custom-confirm-modal": FakeLocator(visible=False),
                "#cancel-custom-confirm-modal": FakeLocator(),
            }
        )
        def check_unscheduled(*, force=False):
            unscheduled_radio.value = "checked"
            unscheduled_radio.attributes["force"] = force

        unscheduled_radio.check = check_unscheduled
        priority.check = lambda force=False: setattr(priority, "value", "checked")

        add_unscheduled_task(page, "Linked timer task", 45, category="work/project")

        self.assertEqual(unscheduled_radio.value, "checked")
        self.assertTrue(unscheduled_radio.attributes["force"])
        self.assertEqual(description.value, "Linked timer task")
        self.assertEqual(duration_hours.value, "0")
        self.assertEqual(duration_minutes.value, "45")
        self.assertEqual(category.value, "work/project")
        self.assertEqual(submit_button.clicks, 1)

    def test_add_active_scheduled_task_uses_current_browser_time(self):
        scheduled_radio = FakeLocator()
        description = FakeLocator()
        start_time = FakeLocator()
        duration_hours = FakeLocator()
        duration_minutes = FakeLocator()
        submit_button = FakeLocator()
        page = FakePage(
            {
                "#scheduled": scheduled_radio,
                task_form_input_selector("description"): description,
                task_form_input_selector("start-time"): start_time,
                task_form_input_selector("duration-hours"): duration_hours,
                task_form_input_selector("duration-minutes"): duration_minutes,
                "#task-form button[type='submit']": submit_button,
            }
        )
        scheduled_radio.check = lambda: setattr(scheduled_radio, "value", "checked")
        page.evaluate = lambda _script, _payload=None: "14:10"

        add_active_scheduled_task(page, "Playwright active task", 20)

        self.assertEqual(scheduled_radio.value, "checked")
        self.assertEqual(description.value, "Playwright active task")
        self.assertEqual(start_time.value, "14:10")
        self.assertEqual(duration_hours.value, "0")
        self.assertEqual(duration_minutes.value, "20")
        self.assertEqual(submit_button.clicks, 1)

    def test_get_relative_browser_time_uses_browser_clock_offset(self):
        page = FakePage({})
        evaluations = []

        def evaluate(script, payload=None):
            evaluations.append((script, payload))
            return "13:25"

        page.evaluate = evaluate

        result = get_relative_browser_time(page, -55)

        self.assertEqual(result, "13:25")
        self.assertEqual(evaluations, [(unittest.mock.ANY, -55)])

    def test_start_activity_timer_uses_add_form_when_no_timer_is_running(self):
        activity_radio = FakeLocator()
        description = FakeLocator()
        add_task_button = FakeLocator(text_values=["Log Activity"])
        start_timer_button = FakeLocator()
        timer_display = FakeLocator(visible=True)
        timer_description = FakeLocator()
        page = FakePage(
            {
                "#activity": activity_radio,
                "#add-task-btn": add_task_button,
                task_form_input_selector("description"): description,
                "#start-timer-btn": start_timer_button,
                "#timer-display": timer_display,
                "#timer-description": timer_description,
            }
        )
        page.evaluate = (
            lambda script, payload=None: setattr(activity_radio, "value", "checked")
            if "activity.checked = true" in script
            else page.evaluations.append((script, payload))
        )
        timer_display.visible = False

        original_click = start_timer_button.click

        def click_and_show_timer():
            original_click()
            timer_display.visible = True
            timer_description.value = description.value

        start_timer_button.click = click_and_show_timer

        start_activity_timer(page, "Focus timer")

        self.assertEqual(activity_radio.value, "checked")
        self.assertEqual(description.value, "Focus timer")
        self.assertEqual(start_timer_button.clicks, 1)

    def test_start_activity_timer_uses_next_activity_draft_when_timer_is_running(self):
        activity_radio = FakeLocator()
        add_task_button = FakeLocator(text_values=["Add Task"])
        start_timer_button = FakeLocator()
        timer_display = FakeLocator(visible=True)
        timer_description = FakeLocator()
        next_description = FakeLocator()
        next_category = FakeLocator()
        page = FakePage(
            {
                "#activity": activity_radio,
                "#add-task-btn": add_task_button,
                "#start-timer-btn": start_timer_button,
                "#timer-display": timer_display,
                "#timer-description": timer_description,
                "#next-activity-description": next_description,
                "#next-activity-category": next_category,
            }
        )
        page.evaluate = (
            lambda script, payload=None: setattr(activity_radio, "value", "checked")
            if "activity.checked = true" in script
            else page.evaluations.append((script, payload))
        )
        original_click = start_timer_button.click

        def click_and_replace_timer():
            original_click()
            timer_description.value = next_description.value

        start_timer_button.click = click_and_replace_timer

        start_activity_timer(page, "Replacement timer", category="work/project")

        self.assertEqual(next_description.value, "Replacement timer")
        self.assertEqual(next_category.value, "work/project")
        self.assertEqual(start_timer_button.clicks, 1)

    def test_start_timer_from_unscheduled_task_clicks_task_timer_action_and_waits_for_ui(self):
        task_id = "unsched-123"
        start_button = FakeLocator()
        timer_display = FakeLocator(visible=True)
        timer_description = FakeLocator()
        page = FakePage(
            {
                f'.task-card[data-task-id="{task_id}"] .unscheduled-task-actions-menu': FakeLocator(),
                f'.task-card[data-task-id="{task_id}"] .btn-start-unscheduled-timer': start_button,
                "#timer-display": timer_display,
                "#timer-description": timer_description,
            }
        )
        timer_display.visible = False
        original_click = start_button.click

        def click_and_show_linked_timer():
            original_click()
            timer_display.visible = True
            timer_description.value = "Linked task"

        start_button.click = click_and_show_linked_timer

        start_timer_from_unscheduled_task(page, task_id, "Linked task")

        self.assertEqual(start_button.clicks, 1)

    def test_stop_activity_timer_clicks_stop_button_and_waits_for_form(self):
        timer_display = FakeLocator(visible=True)
        stop_button = FakeLocator()
        page = FakePage({"#timer-display": timer_display, "#timer-stop-btn": stop_button})

        original_click = stop_button.click

        def click_and_hide_timer():
            original_click()
            timer_display.visible = False

        stop_button.click = click_and_hide_timer

        stop_activity_timer(page)

        self.assertEqual(stop_button.clicks, 1)
        self.assertFalse(timer_display.visible)

    def test_get_running_activity_config_returns_matching_config_doc(self):
        docs = [
            {"_id": "config-categories", "docType": "config"},
            {
                "_id": "config-running-activity",
                "docType": "config",
                "description": "Focus timer",
                "startDateTime": "2026-04-09T10:00:00.000Z",
            },
        ]

        result = get_running_activity_config("room-a", docs)

        self.assertEqual(result["id"], "config-running-activity")
        self.assertEqual(result["description"], "Focus timer")

    def test_ensure_activity_doc_present_requires_activity_doc_type(self):
        docs = [
            {"_id": "task-1", "docType": "task", "description": "Not activity"},
            {"_id": "activity-1", "docType": "activity", "description": "Focus block"},
        ]

        result = ensure_activity_doc_present("room-a", "Focus block", docs)

        self.assertEqual(result["id"], "activity-1")

    @patch("scripts.e2e_helpers.read_docs")
    def test_wait_for_activity_doc_waits_until_activity_persists(self, mock_read_docs):
        mock_read_docs.side_effect = [
            [],
            [{"_id": "activity-1", "docType": "activity", "description": "Focus block"}],
        ]
        page = FakePage({})

        result = wait_for_activity_doc(page, "room-a", "Focus block", timeout_s=0.05, interval_s=0)

        self.assertEqual(result["id"], "activity-1")

    @patch("scripts.e2e_helpers.read_docs")
    def test_wait_for_running_activity_config_waits_until_config_persists(self, mock_read_docs):
        mock_read_docs.side_effect = [
            [],
            [
                {
                    "_id": "config-running-activity",
                    "docType": "config",
                    "description": "Focus timer",
                }
            ],
        ]
        page = FakePage({})

        result = wait_for_running_activity_config(
            page, "room-a", timeout_s=0.05, interval_s=0
        )

        self.assertEqual(result["id"], "config-running-activity")

    @patch("scripts.e2e_helpers.read_docs")
    def test_wait_for_running_activity_config_waits_until_matching_values_persist(
        self, mock_read_docs
    ):
        mock_read_docs.side_effect = [
            [
                {
                    "_id": "config-running-activity",
                    "docType": "config",
                    "description": "Current timer",
                    "category": "work/project",
                }
            ],
            [
                {
                    "_id": "config-running-activity",
                    "docType": "config",
                    "description": "Replacement timer",
                    "category": "work/comms",
                }
            ],
        ]
        page = FakePage({})

        result = wait_for_running_activity_config(
            page,
            "room-a",
            expected_description="Replacement timer",
            expected_category="work/comms",
            timeout_s=0.05,
            interval_s=0,
        )

        self.assertEqual(result["description"], "Replacement timer")
        self.assertEqual(result["category"], "work/comms")

    @patch("scripts.e2e_helpers.read_docs")
    def test_wait_for_task_doc_waits_until_task_persists(self, mock_read_docs):
        mock_read_docs.side_effect = [
            [],
            [{"_id": "task-1", "docType": "task", "description": "Focus task"}],
        ]
        page = FakePage({})

        result = wait_for_task_doc(page, "room-a", "Focus task", timeout_s=0.05, interval_s=0)

        self.assertEqual(result["id"], "task-1")

    def test_wait_for_input_value_waits_until_field_matches(self):
        input_locator = FakeLocator()
        input_locator.value = ""
        input_locator.text_values = []
        page = FakePage({'form[data-activity-edit] [name="description"]': input_locator})

        original_input_value = input_locator.input_value
        calls = {"count": 0}

        def delayed_value():
            calls["count"] += 1
            if calls["count"] >= 2:
                input_locator.value = "Playwright editable activity"
            return original_input_value()

        input_locator.input_value = delayed_value

        result = wait_for_input_value(
            page,
            'form[data-activity-edit] [name="description"]',
            "Playwright editable activity",
            description="inline activity description preload",
            timeout_s=0.05,
            interval_s=0,
        )

        self.assertEqual(result, "Playwright editable activity")

    def test_wait_for_activity_row_text_uses_activity_scoped_selector(self):
        row = FakeLocator(text_values=["", "Focus block"])
        page = FakePage({'div.activity-item[data-activity-id="activity-1"]': row})

        result = wait_for_activity_row_text(
            page,
            "activity-1",
            "Focus block",
            timeout_s=0.05,
            interval_s=0,
        )

        self.assertEqual(result, "Focus block")

    def test_wait_for_running_timer_ui_waits_for_visible_timer_and_description(self):
        timer_display = FakeLocator(visible=False)
        timer_description = FakeLocator()
        page = FakePage({"#timer-display": timer_display, "#timer-description": timer_description})

        original_is_visible = timer_display.is_visible
        calls = {"count": 0}

        def delayed_visible():
            calls["count"] += 1
            if calls["count"] >= 2:
                timer_display.visible = True
                timer_description.value = "Focus timer"
            return original_is_visible()

        timer_display.is_visible = delayed_visible

        wait_for_running_timer_ui(
            page,
            "Focus timer",
            timeout_s=0.05,
            interval_s=0,
        )

    def test_assert_phase5_insights_view_requires_summary_timeline_and_log(self):
        page = FakePage(
            {
                "#insights-view": FakeLocator(visible=True),
                "#insights-summary": FakeLocator(text_values=["Planned Actual Completed"]),
                "#insights-timeline [data-timeline-block=\"planned\"]": FakeLocator(count=1),
                "#insights-timeline [data-timeline-block=\"actual\"]": FakeLocator(count=1),
                "#insights-timeline": FakeLocator(
                    text_values=[
                        "Planned Playwright insights auto-log Actual Playwright insights auto-log "
                        "Playwright insights live timer"
                    ]
                ),
                "#insights-activity-list": FakeLocator(
                    text_values=["Playwright insights auto-log"]
                ),
            }
        )

        assert_phase5_insights_view(
            page,
            activity_description="Playwright insights auto-log",
            running_timer_description="Playwright insights live timer",
            timeout_s=0.05,
            interval_s=0,
        )

    def test_assert_selected_trend_day_visible_uses_browser_layout(self):
        page = FakePage({})
        evaluations = []

        def evaluate(script, payload=None):
            evaluations.append((script, payload))
            return {"ok": True}

        page.evaluate = evaluate

        assert_selected_trend_day_visible(page)

        self.assertEqual(len(evaluations), 1)

    def test_assert_selected_trend_day_visible_reports_hidden_selection(self):
        page = FakePage({})
        page.evaluate = lambda _script, _payload=None: {
            "ok": False,
            "reason": "outside strip",
            "stripLeft": 10,
            "stripRight": 110,
            "selectedLeft": 140,
            "selectedRight": 220,
        }

        with self.assertRaisesRegex(ValueError, "outside strip"):
            assert_selected_trend_day_visible(page)

    def test_assert_trend_strip_scrollbar_hidden_and_scrollable_checks_real_scroll(self):
        page = FakePage({})
        page.evaluate = lambda _script, _payload=None: {"ok": True}

        assert_trend_strip_scrollbar_hidden_and_scrollable(page)

    def test_assert_insights_rerender_preserves_vertical_scroll_clicks_delete_once(self):
        delete_button = FakeLocator()
        page = FakePage(
            {
                '#insights-activity-list div.activity-item[data-activity-id="activity-1"] '
                ".btn-delete-activity": delete_button
            }
        )
        scroll_values = iter([900, 904, 906])
        page.evaluate = lambda _script, _payload=None: next(scroll_values)

        assert_insights_rerender_preserves_vertical_scroll(
            page,
            "activity-1",
            timeout_s=0.05,
            interval_s=0,
        )

        self.assertEqual(delete_button.scrolls, 1)
        self.assertEqual(delete_button.clicks, 1)

    def test_assert_trend_day_selection_scopes_details_clicks_day_and_checks_log(self):
        day = FakeLocator(attributes={"data-selected": "true"})
        activity_list = FakeLocator(text_values=["Prior day smoke activity"])
        selected_day = FakeLocator(text_values=["Sun, Jun 14"])
        page = FakePage(
            {
                '[data-trend-day="2026-06-14"]': day,
                "#insights-activity-list": activity_list,
                "#insights-selected-day": selected_day,
            }
        )

        assert_trend_day_selection_scopes_details(
            page,
            selected_date="2026-06-14",
            expected_date_text="Sun, Jun 14",
            expected_activity_description="Prior day smoke activity",
            timeout_s=0.05,
            interval_s=0,
        )

        self.assertEqual(day.clicks, 1)

    def test_assert_activity_data_issue_badge_requires_badge_and_activity_text(self):
        page = FakePage(
            {
                "#insights-activity-list": FakeLocator(
                    text_values=["Overlap smoke Data issue Overlapping activity"]
                )
            }
        )

        assert_activity_data_issue_badge(
            page,
            expected_activity_description="Overlap smoke",
            timeout_s=0.05,
            interval_s=0,
        )

    def test_assert_running_timer_id_reused_by_stopped_activity_compares_activity_id(self):
        assert_running_timer_id_reused_by_stopped_activity(
            {"activityId": "activity-running-1"},
            {"id": "activity-running-1"},
        )

        with self.assertRaisesRegex(ValueError, "did not reuse"):
            assert_running_timer_id_reused_by_stopped_activity(
                {"activityId": "activity-running-1"},
                {"id": "activity-other"},
            )

    def test_build_relative_day_activity_doc_uses_browser_local_date(self):
        page = FakePage({})
        page.evaluate = lambda _script, payload=None: {
            "id": payload["id"],
            "_id": payload["id"],
            "docType": "activity",
            "description": payload["description"],
            "startDateTime": "2026-06-14T13:00:00.000Z",
            "endDateTime": "2026-06-14T13:30:00.000Z",
            "duration": payload["durationMinutes"],
            "dateText": "Sun, Jun 14",
            "localDate": "2026-06-14",
        }

        doc = build_relative_day_activity_doc(
            page,
            doc_id="activity-prior-day",
            description="Prior day",
            day_offset=-1,
            start_hour=9,
            start_minute=0,
            duration_minutes=30,
        )

        self.assertEqual(doc["id"], "activity-prior-day")
        self.assertEqual(doc["dateText"], "Sun, Jun 14")
        self.assertEqual(doc["localDate"], "2026-06-14")

    @patch("scripts.preview_smoke.scenarios.assert_running_timer_id_reused_by_stopped_activity")
    @patch("scripts.preview_smoke.scenarios.assert_activity_data_issue_badge")
    @patch("scripts.preview_smoke.scenarios.assert_trend_day_selection_scopes_details")
    @patch("scripts.preview_smoke.scenarios.assert_insights_rerender_preserves_vertical_scroll")
    @patch("scripts.preview_smoke.scenarios.assert_trend_strip_scrollbar_hidden_and_scrollable")
    @patch("scripts.preview_smoke.scenarios.assert_selected_trend_day_visible")
    @patch("scripts.preview_smoke.scenarios.assert_phase5_insights_view")
    @patch("scripts.preview_smoke.scenarios.stop_activity_timer")
    @patch("scripts.preview_smoke.scenarios.wait_for_running_activity_config")
    @patch("scripts.preview_smoke.scenarios.start_activity_timer")
    @patch("scripts.preview_smoke.scenarios.wait_for_activity_doc")
    @patch("scripts.preview_smoke.scenarios.complete_scheduled_task_via_ui")
    @patch("scripts.preview_smoke.scenarios.wait_for_task_doc")
    @patch("scripts.preview_smoke.scenarios.add_active_scheduled_task")
    @patch("scripts.preview_smoke.scenarios.seed_docs")
    @patch("scripts.preview_smoke.scenarios.build_relative_day_activity_doc")
    @patch("scripts.preview_smoke.scenarios.wait_for_main_app")
    @patch("scripts.preview_smoke.scenarios.set_activities_enabled")
    def test_run_phase5_insights_smoke_seeds_activity_and_opens_insights(
        self,
        mock_set_activities_enabled,
        mock_wait_for_main_app,
        mock_build_relative_day_activity_doc,
        mock_seed_docs,
        mock_add_active_scheduled_task,
        mock_wait_for_task_doc,
        mock_complete_scheduled_task_via_ui,
        mock_wait_for_activity_doc,
        mock_start_activity_timer,
        mock_wait_for_running_activity_config,
        mock_stop_activity_timer,
        mock_assert_phase5_insights_view,
        mock_assert_selected_trend_day_visible,
        mock_assert_trend_strip_scrollbar_hidden_and_scrollable,
        mock_assert_insights_rerender_preserves_vertical_scroll,
        mock_assert_trend_day_selection_scopes_details,
        mock_assert_activity_data_issue_badge,
        mock_assert_running_timer_id_reused_by_stopped_activity,
    ):
        insights_button = FakeLocator()
        tasks_button = FakeLocator()
        page = FakePage(
            {"#view-toggle-insights": insights_button, "#view-toggle-tasks": tasks_button}
        )
        mock_wait_for_task_doc.return_value = {"id": "task-insights"}
        mock_wait_for_activity_doc.side_effect = [
            {"id": "activity-insights"},
            {"id": "activity-running"},
        ]
        mock_wait_for_running_activity_config.return_value = {"activityId": "activity-running"}
        mock_start_activity_timer.side_effect = lambda page, description, room_code: None
        mock_build_relative_day_activity_doc.side_effect = [
            {
                "id": "activity-prior-day",
                "_id": "activity-prior-day",
                "description": "Playwright prior-day insights",
                "localDate": "2026-06-14",
                "dateText": "Sun, Jun 14",
            },
            {"id": "activity-overlap-a", "_id": "activity-overlap-a"},
            {"id": "activity-overlap-b", "_id": "activity-overlap-b"},
        ]

        run_phase5_insights_smoke(page, "room-a")

        mock_set_activities_enabled.assert_called_once_with(page, True)
        self.assertIn(("reload", "load"), page.evaluations)
        self.assertEqual(mock_wait_for_main_app.call_args_list, [unittest.mock.call(page)] * 2)
        mock_seed_docs.assert_called_once()
        mock_add_active_scheduled_task.assert_called_once_with(
            page,
            "Playwright insights auto-log",
            20,
        )
        mock_complete_scheduled_task_via_ui.assert_called_once_with(page, "task-insights")
        self.assertEqual(
            mock_wait_for_activity_doc.call_args_list,
            [
                unittest.mock.call(page, "room-a", "Playwright insights auto-log"),
                unittest.mock.call(page, "room-a", "Playwright insights live timer"),
            ],
        )
        mock_start_activity_timer.assert_called_once_with(
            page,
            "Playwright insights live timer",
            room_code="room-a",
        )
        self.assertEqual(insights_button.clicks, 1)
        self.assertEqual(tasks_button.clicks, 1)
        mock_stop_activity_timer.assert_called_once_with(page)
        mock_assert_phase5_insights_view.assert_called_once_with(
            page,
            activity_description="Playwright insights auto-log",
            running_timer_description="Playwright insights live timer",
        )
        mock_assert_selected_trend_day_visible.assert_called_once_with(page)
        mock_assert_trend_strip_scrollbar_hidden_and_scrollable.assert_called_once_with(page)
        mock_assert_insights_rerender_preserves_vertical_scroll.assert_called_once_with(
            page,
            "activity-insights",
        )
        mock_assert_trend_day_selection_scopes_details.assert_called_once_with(
            page,
            selected_date="2026-06-14",
            expected_date_text="Sun, Jun 14",
            expected_activity_description="Playwright prior-day insights",
        )
        mock_assert_activity_data_issue_badge.assert_called_once_with(
            page,
            expected_activity_description="Playwright overlap issue second",
        )
        mock_assert_running_timer_id_reused_by_stopped_activity.assert_called_once()

    def test_complete_scheduled_task_via_ui_clicks_task_checkbox(self):
        checkbox = FakeLocator()
        page = FakePage(
            {
                '[data-task-id="sched-123"] .checkbox': checkbox,
                "#custom-confirm-modal": FakeLocator(visible=False),
                "#ok-custom-confirm-modal": FakeLocator(),
            }
        )

        complete_scheduled_task_via_ui(page, "sched-123")

        self.assertEqual(checkbox.clicks, 1)

    def test_complete_scheduled_task_via_ui_confirms_late_completion_modal(self):
        checkbox = FakeLocator()
        confirm_modal = FakeLocator(visible=True)
        confirm_button = FakeLocator()
        page = FakePage(
            {
                '[data-task-id="sched-123"] .checkbox': checkbox,
                "#custom-confirm-modal": confirm_modal,
                "#ok-custom-confirm-modal": confirm_button,
            }
        )

        complete_scheduled_task_via_ui(page, "sched-123")

        self.assertEqual(checkbox.clicks, 1)
        self.assertEqual(confirm_button.clicks, 1)

    def test_arm_unscheduled_delete_confirm_waits_for_confirming_state(self):
        page = DeleteStatePage("unsched-123")

        original_click = page.button.click

        def click_and_advance():
            original_click()
            page.state = "confirming"

        page.button.click = click_and_advance

        arm_unscheduled_delete_confirm(page, "unsched-123", timeout_s=0.05, interval_s=0)

        self.assertEqual(page.button.clicks, 1)
        self.assertEqual(page.state, "confirming")

    @patch("scripts.e2e_helpers.wait_until")
    def test_wait_for_activity_failure_alert_accepts_visible_modal(self, mock_wait_until):
        page = FakePage({"#custom-alert-modal": FakeLocator(visible=True)})
        mock_wait_until.side_effect = lambda predicate, *_args, **_kwargs: predicate()

        wait_for_activity_failure_alert(page, "room-a", "Failed activity")

        self.assertEqual(mock_wait_until.call_count, 1)

    @patch("scripts.e2e_helpers.read_docs")
    @patch("scripts.e2e_helpers.wait_until")
    def test_wait_for_activity_failure_alert_raises_when_activity_persists(
        self, mock_wait_until, mock_read_docs
    ):
        page = FakePage({"#custom-alert-modal": FakeLocator(visible=False)})
        mock_read_docs.return_value = [
            {"_id": "activity-1", "docType": "activity", "description": "Failed activity"}
        ]
        mock_wait_until.side_effect = lambda predicate, *_args, **_kwargs: predicate()

        with self.assertRaisesRegex(ValueError, "did not fire"):
            wait_for_activity_failure_alert(page, "room-a", "Failed activity")

    def test_wait_for_room_code_waits_for_exact_room_match(self):
        page = FakePage(
            {
                "#room-code-display": FakeLocator(
                    text_values=["preview-smoke-alpha", "preview-smoke-legacy"]
                )
            }
        )

        wait_for_room_code(page, "preview-smoke-legacy", timeout_s=0.05, interval_s=0)

    def test_open_scheduled_edit_form_retries_until_form_is_visible(self):
        task_id = "sched-123"
        button_selector = f'[data-task-id="{task_id}"] .btn-edit'
        form_selector = f"#edit-task-{task_id}"
        button = FakeLocator()
        form = FakeLocator(visible=False)
        form.wait_failures_before_visible = 1
        page = FakePage(
            {
                f'[data-task-id="{task_id}"] .task-actions-menu': FakeLocator(),
                button_selector: button,
                form_selector: form,
            }
        )

        selector = open_scheduled_edit_form(
            page, task_id, attempts=3, form_timeout_ms=5, retry_delay_ms=0
        )

        self.assertEqual(selector, form_selector)
        self.assertEqual(button.clicks, 2)
        self.assertEqual(button.scrolls, 2)
        self.assertEqual(form.wait_calls, 2)

    def test_open_scheduled_edit_form_retries_after_transient_detach(self):
        task_id = "sched-detached"
        button_selector = f'[data-task-id="{task_id}"] .btn-edit'
        form_selector = f"#edit-task-{task_id}"
        button = FakeLocator()
        button.scroll_failures_before_success = 1
        form = FakeLocator(visible=False)
        page = FakePage(
            {
                f'[data-task-id="{task_id}"] .task-actions-menu': FakeLocator(),
                button_selector: button,
                form_selector: form,
            }
        )

        selector = open_scheduled_edit_form(
            page, task_id, attempts=3, form_timeout_ms=5, retry_delay_ms=0
        )

        self.assertEqual(selector, form_selector)
        self.assertEqual(button.clicks, 1)

    def test_get_unscheduled_delete_state_reads_atomic_page_state(self):
        page = DeleteStatePage("unsched-123")
        page.state = "confirming"

        self.assertEqual(get_unscheduled_delete_state(page, "unsched-123"), "confirming")
        self.assertEqual(len(page.evaluations), 1)

    def test_delete_unscheduled_task_via_ui_waits_for_confirm_state_before_second_click(self):
        task_id = "unsched-123"
        page = DeleteStatePage(task_id)

        original_click = page.button.click

        def click_and_advance():
            original_click()
            if page.state == "idle":
                page.state = "confirming"
            elif page.state == "confirming":
                page.state = "deleted"

        page.button.click = click_and_advance

        delete_unscheduled_task_via_ui(page, task_id, timeout_s=0.05, interval_s=0)

        self.assertEqual(page.button.clicks, 2)
        self.assertEqual(page.state, "deleted")

    def test_delete_unscheduled_task_via_ui_polls_after_confirm_without_clicking_again(self):
        task_id = "unsched-retry"
        page = DeleteStatePage(task_id)

        original_click = page.button.click

        def click_and_advance():
            original_click()
            if page.state == "idle":
                page.state = "confirming"
            elif page.state == "confirming":
                page.queued_state_reads = ["confirming", "deleted"]

        page.button.click = click_and_advance

        delete_unscheduled_task_via_ui(page, task_id, timeout_s=0.05, interval_s=0)

        self.assertEqual(page.button.clicks, 2)
        self.assertEqual(page.state, "deleted")

    def test_clear_all_tasks_via_ui_waits_for_dropdown_and_confirm_modal(self):
        trigger = FakeLocator()
        option = FakeLocator(visible=False)
        confirm_button = FakeLocator()
        confirm_modal = FakeLocator()
        option.wait_failures_before_visible = 1
        confirm_button.wait_failures_before_visible = 1
        page = FakePage(
            {
                "#clear-options-dropdown-trigger-btn": trigger,
                "#clear-all-tasks-option": option,
                "#ok-custom-confirm-modal": confirm_button,
                "#custom-confirm-modal": confirm_modal,
            }
        )

        clear_all_tasks_via_ui(page, option_timeout_ms=5, confirm_timeout_ms=5)

        self.assertGreaterEqual(trigger.clicks, 2)
        self.assertEqual(option.clicks, 1)
        self.assertEqual(confirm_button.clicks, 1)
        self.assertGreaterEqual(option.wait_calls, 1)
        self.assertGreaterEqual(confirm_button.wait_calls, 1)
        self.assertGreaterEqual(confirm_modal.wait_calls, 1)

    def test_clear_all_tasks_via_ui_falls_back_to_programmatic_option_click(self):
        trigger = FakeLocator()
        option = FakeLocator(visible=False)
        option.wait_failures_before_visible = 3
        confirm_button = FakeLocator()
        confirm_modal = FakeLocator()
        page = FakePage(
            {
                "#clear-options-dropdown-trigger-btn": trigger,
                "#clear-all-tasks-option": option,
                "#ok-custom-confirm-modal": confirm_button,
                "#custom-confirm-modal": confirm_modal,
            }
        )

        clear_all_tasks_via_ui(
            page,
            option_timeout_ms=5,
            confirm_timeout_ms=5,
            attempts=3,
            retry_delay_ms=0,
        )

        self.assertEqual(option.evaluate_calls, 1)
        self.assertEqual(confirm_button.clicks, 1)

    def test_fill_locator_value_retries_until_input_matches(self):
        page = FakePage({})
        locator = FakeLocator()
        locator.fill_failures_before_sticks = 1

        fill_locator_value(
            page,
            locator,
            "Playwright beta task",
            description="beta task description",
            retry_delay_ms=0,
        )

        self.assertEqual(locator.value, "Playwright beta task")

    def test_wait_for_text_in_locator_waits_for_expected_text(self):
        page = FakePage({"#scheduled-task-list": FakeLocator(text_values=["Loading", "Edited task"])})

        wait_for_text_in_locator(
            page,
            "#scheduled-task-list",
            "Edited task",
            description="scheduled task list",
            timeout_s=0.05,
            interval_s=0,
        )

    def test_add_category_via_settings_does_not_toggle_form_closed_when_already_visible(self):
        add_button = FakeLocator()
        form = FakeLocator(visible=True)
        group_select = FakeLocator()
        category_input = FakeLocator()
        page = FakePage(
            {
                "#add-category-btn": add_button,
                "#add-category-form": form,
                '#add-category-form select[name="parent-group"]': group_select,
                '#add-category-form input[name="category-label"]': category_input,
            }
        )

        add_category_via_settings(page, "break", "Walk")

        self.assertEqual(add_button.clicks, 0)
        self.assertEqual(form.evaluate_calls, 1)
        self.assertEqual(group_select.value, "break")
        self.assertEqual(category_input.value, "Walk")

if __name__ == "__main__":
    unittest.main()
