import {
    handleActivityAwareFormSubmit,
    handleActivityListClick,
    handleActivityListSubmit,
    handleActivityListKeydown,
    handleActivityListInput,
    refreshTodayActivitySummary
} from './ui-handlers.js';
import { initializeTimerUI, syncTimerFormState } from './timer-ui.js';
import {
    getActivityOverlapTruncationPreviewForDate,
    getRunningActivity,
    truncateActivityOverlapsForDate
} from './manager.js';
import { askConfirmation, showAlert, showCustomAlert } from '../modal-manager.js';
import { showToast } from '../toast-manager.js';
import {
    expandInsightsActivityLogLimit,
    setInsightsSelectedDate,
    setSelectedTimelineBlock,
    setInsightsTrendDateRange
} from './insights-renderer.js';
import {
    buildActivityOverlapRepairPreview,
    getSelectedOverlapRepairActivityIds
} from './overlap-repair-preview.js';

function runWithPreservedWindowScroll(callback) {
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;

    callback();

    const restoreScroll = () => {
        window.scrollTo(scrollX, scrollY);
    };

    if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(restoreScroll);
    } else {
        window.setTimeout(restoreScroll, 0);
    }
}

function getRefreshUiForClickTarget(target, refreshUI) {
    if (target?.closest?.('#insights-view')) {
        return () => runWithPreservedWindowScroll(refreshUI);
    }

    return refreshUI;
}

/**
 * Create app-level callbacks that bridge generic task UI events to Activities behavior.
 * @param {Object} options
 * @param {Function} options.getActivitiesEnabled
 * @param {Function} options.refreshUI
 * @param {Function} options.resetAllConfirmingDeleteFlags
 * @param {Function} options.handleTaskSubmit
 * @param {Function} options.focusTaskDescriptionInput
 * @param {Function} options.resetTaskFormPreviewState
 * @param {Function} options.initializeTaskTypeToggle
 * @returns {{ onTaskFormSubmit: Function, onGlobalClick: Function }}
 */
export function createActivityAppCallbacks({
    getActivitiesEnabled,
    refreshUI,
    resetAllConfirmingDeleteFlags,
    handleTaskSubmit,
    focusTaskDescriptionInput,
    resetTaskFormPreviewState,
    initializeTaskTypeToggle
}) {
    return {
        onTaskFormSubmit: async (formElement) => {
            await handleActivityAwareFormSubmit(formElement, {
                activitiesEnabled: getActivitiesEnabled(),
                resetTaskFormPreviewState,
                initializeTaskTypeToggle,
                focusTaskDescriptionInput,
                handleTaskSubmit
            });
        },
        onGlobalClick: (event) => {
            handleActivityListClick(event.target, {
                refreshUI: getRefreshUiForClickTarget(event.target, refreshUI),
                resetAllConfirmingDeleteFlags
            });
        }
    };
}

function getRepairedActivitiesMessage(count) {
    return count === 1 ? 'Repaired 1 overlap.' : `Repaired ${count} overlaps.`;
}

async function handleTruncateActivityOverlaps(date, { refreshUI }) {
    const preview = getActivityOverlapTruncationPreviewForDate(date);
    if (!preview?.success) {
        if (preview?.reason) {
            await showAlert(preview.reason, 'amber');
        }
        return;
    }

    if (!preview.truncatedCount) {
        if (preview.unresolvedOverlapCount) {
            await showCustomAlert(
                'Review overlaps',
                buildActivityOverlapRepairPreview(preview),
                'slate',
                'Done',
                'wide'
            );
        }
        return;
    }

    const previewContent = buildActivityOverlapRepairPreview(preview);
    const confirmed = await askConfirmation(
        previewContent,
        { ok: 'Repair selected', cancel: 'Cancel' },
        'slate',
        'wide',
        'Review overlap fixes'
    );

    if (!confirmed) {
        return;
    }

    const selectedActivityIds = getSelectedOverlapRepairActivityIds(previewContent);
    if (selectedActivityIds.length === 0) {
        return;
    }

    const result = await truncateActivityOverlapsForDate(date, {
        ...preview,
        selectedActivityIds
    });
    if (!result?.success) {
        refreshUI();
        await showAlert(
            result?.reason ||
                'The overlap changes could not be saved. Review the warnings and try again.',
            'amber'
        );
        if (result?.code === 'partial-failure') {
            return handleTruncateActivityOverlaps(date, { refreshUI });
        }
        return;
    }

    refreshUI();
    showToast(getRepairedActivitiesMessage(result.truncatedCount || 0), { theme: 'amber' });
}

function handleOverlapRepairClick(event, { refreshUI }) {
    const truncateButton = event.target.closest('[data-truncate-activity-overlaps]');
    if (!truncateButton) {
        return false;
    }

    const date = truncateButton.dataset.truncateActivityOverlapsDate;
    if (date) {
        void handleTruncateActivityOverlaps(date, { refreshUI });
    }
    return true;
}

/**
 * Initialize Activities event handlers and timer UI for the current app lifecycle.
 * @param {Object} options
 * @param {AbortSignal} options.signal
 * @param {Function} options.refreshUI
 * @param {Function} options.refreshTaskDisplays
 * @param {Function} options.getActivitiesEnabled
 * @param {Function} [options.renderInsights]
 */
export function initializeActivityUi({
    signal,
    refreshUI,
    refreshTaskDisplays,
    getActivitiesEnabled,
    renderInsights = () => {}
}) {
    initializeTimerUI({
        refreshUI: refreshTaskDisplays,
        refreshActivitySummary: () => refreshTodayActivitySummary(getActivitiesEnabled())
    });

    function listen(id, type, handle) {
        document.getElementById(id)?.addEventListener(type, handle, { signal });
    }

    for (const id of ['activity-list', 'insights-activity-list']) {
        listen(id, 'submit', (event) => handleActivityListSubmit(event, { refreshUI }));
        listen(id, 'keydown', (event) => handleActivityListKeydown(event, { refreshUI }));
        listen(id, 'input', handleActivityListInput);
        listen(id, 'click', (event) => {
            if (handleOverlapRepairClick(event, { refreshUI })) event.stopPropagation();
        });
    }

    listen('insights-trends', 'click', ({ target }) => {
        const range = target.closest('[data-trend-range-start][data-trend-range-end]');
        if (range) {
            setInsightsTrendDateRange({
                startDate: range.dataset.trendRangeStart,
                endDate: range.dataset.trendRangeEnd
            });
        } else {
            const day = target.closest('[data-trend-day]');
            if (!day) return;
            setInsightsSelectedDate(day.dataset.trendDay);
        }
        renderInsights();
    });
    listen('insights-timeline', 'click', ({ target }) => {
        const block = target.closest('[data-timeline-block-id]');
        if (block) {
            setSelectedTimelineBlock(block.dataset.timelineBlockId);
            renderInsights();
        }
    });
    listen('insights-activity-log', 'click', (event) => {
        if (handleOverlapRepairClick(event, { refreshUI })) return;
        if (event.target.closest('[data-show-more-activities]')) {
            expandInsightsActivityLogLimit(50);
            renderInsights();
        }
    });
}

/**
 * Sync form mode and timer fields after loading a persisted running timer.
 * @param {boolean} activitiesEnabled
 */
export function syncRestoredRunningTimer(activitiesEnabled) {
    if (!activitiesEnabled) {
        return;
    }

    const runningActivity = getRunningActivity();
    if (runningActivity) {
        const activityRadio = document.getElementById('activity');
        if (activityRadio instanceof HTMLInputElement && !activityRadio.checked) {
            activityRadio.checked = true;
            activityRadio.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    syncTimerFormState();
}

/**
 * Refresh the timer display when the running timer may have changed.
 * @param {boolean} activitiesEnabled
 */
export function syncRunningTimerDisplay(activitiesEnabled) {
    if (!activitiesEnabled) {
        return;
    }

    syncTimerFormState();
}
