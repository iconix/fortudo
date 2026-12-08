// Orchestrator: public/js/app.js
import {
    updateTaskStateFromStorage,
    getTaskState,
    resetAllConfirmingDeleteFlags,
    getUnscheduledView,
    moveUnscheduledTask,
    getTodaysScheduledTasks,
    deleteCompletedUnscheduledTasks,
    rolloverPriorDayScheduledTasks,
    waitForUnscheduledMoveSettlement,
    refreshUnscheduledSequenceState,
    hydrateUnscheduledSequenceState
} from './tasks/manager.js';
import { initializeModalEventListeners } from './modal-manager.js';
import {
    extractTaskFormData,
    resetTaskFormPreviewState,
    initializeCategoryDropdownListener,
    getTaskFormElement,
    focusTaskDescriptionInput,
    getReviewedOverlap,
    setupEndTimeHint,
    setupOverlapWarning
} from './tasks/form-utils.js';
import { refreshActiveTaskColor, refreshCurrentGapHighlight } from './tasks/scheduled-renderer.js';
import {
    renderTasks,
    refreshSavedOverlaps,
    refreshUI as refreshDomUI,
    getSuggestedFormStartTime,
    updateStartTimeField,
    initializePageEventListeners,
    refreshStartTimeField,
    initializeTaskTypeToggle,
    startRealTimeClock,
    renderCopyrightYear
} from './dom-renderer.js';
import {
    loadActivitiesState,
    loadRunningActivity,
    getRunningActivity,
    stopTimerAt
} from './activities/manager.js';
import {
    syncActivitiesUI,
    renderTodayActivities,
    getActivityRenderOptions
} from './activities/ui-handlers.js';
import {
    createActivityAppCallbacks,
    initializeActivityUi,
    syncRestoredRunningTimer,
    syncRunningTimerDisplay
} from './activities/app-wiring.js';
import {
    initializeActivitiesViewToggle,
    renderActiveInsightsView
} from './activities/view-toggle.js';
import { maybeShowOnboarding } from './activities/onboarding.js';
import { renderInsightsView } from './activities/insights-renderer.js';
import { createRoomSessionLifecycle } from './app-lifecycle.js';
import {
    prepareStorage,
    loadTasks,
    isStoragePreparationPending,
    waitForQueuedTimerStops,
    createStorageRecoverySession
} from './storage.js';
import { createContractSafetyActions } from './contract-safety-ui.js';
import { loadTaxonomy } from './taxonomy/taxonomy-store.js';
import { isActivitiesEnabled, loadSettings } from './settings-manager.js';
import {
    initializeSettingsModalListeners,
    openSettingsAfterActivitiesReloadIfNeeded,
    renderSettingsContent
} from './settings-renderer.js';
import { maybeShowWhatsNew } from './whats-new.js';
import { refreshTaskCategoryDropdownUI } from './settings/taxonomy-settings.js';
import { logger } from './utils.js';
import { createScheduledTaskCallbacks } from './tasks/scheduled-handlers.js';
import { createUnscheduledTaskActions } from './tasks/unscheduled-handlers.js';
import {
    mountUnscheduledList,
    renderUnscheduledList,
    destroyUnscheduledList
} from './tasks/unscheduled-list.js';
import { handleAddTaskProcess } from './tasks/add-handler.js';
import { initializeClearTasksHandlers } from './tasks/clear-handler.js';
import { showRoomEntryScreen, showMainApp, updateSyncStatusUI } from './room-renderer.js';
import { showToast } from './toast-manager.js';
import { getActiveRoom } from './room-manager.js';
import {
    onSyncStatusChange,
    onSyncDataChange,
    triggerSync,
    waitForIdleSync,
    getSyncStatus,
    isPersistenceAllowed
} from './sync-manager.js';
import { COUCHDB_URL } from './config.js';
import { WHATS_NEW_ANNOUNCEMENT_ENABLED } from './feature-flags.js';
import { registerServiceWorker } from './sw-register.js';
import { createRoomBootQueue } from './room-boot-queue.js';
import { getEditReadiness } from './edit-readiness.js';
import { initializeTaskEditing } from './task-editing-ui.js';
import { createStartupRetry } from './startup-retry-ui.js';
import { initializeManualSync } from './manual-sync-ui.js';
import { initializeRecoveryUI } from './recovery-ui.js';

/** @type {AbortController|null} */
let appLifecycleAbortController = null;

/** @type {{ refreshFromStorage: () => Promise<void>, stopStaleRunningTimerIfNeeded: () => Promise<Object|null>, start: ({ signal }: { signal: AbortSignal }) => void, stop: () => Promise<void> } | null} */
let roomSessionLifecycle = null;
const roomBootQueue = createRoomBootQueue();

/** @type {() => void} */
let refreshTaskDisplays = () => {};

function refreshTaxonomyUI() {
    refreshTaskCategoryDropdownUI();
    refreshTaskDisplays();
}

/**
 * Use an isolated room code for preview deployments so they never touch prod data.
 * @param {string} roomCode
 * @returns {string}
 */
function getStorageRoomCode(roomCode) {
    const host = window.location.hostname || '';
    const isPreviewHost =
        (host.startsWith('fortudo--') && host.endsWith('.web.app')) ||
        (host.startsWith('fortudo--') && host.endsWith('.firebaseapp.com'));
    return isPreviewHost ? `preview-${roomCode}` : roomCode;
}

async function loadTasksIntoState({ readOnly = false, allowDuringPreparation = false } = {}) {
    await waitForUnscheduledMoveSettlement();
    const loadedTasks = await loadTasks();
    updateTaskStateFromStorage(loadedTasks);
    await refreshUnscheduledSequenceState({ readOnly, allowDuringPreparation });
}

async function loadAppState({ readOnly = false, allowDuringPreparation = false } = {}) {
    await loadSettings({ readOnly, allowDuringPreparation });
    syncActivitiesUI(isActivitiesEnabled());
    await loadTaxonomy({ readOnly, allowDuringPreparation });
    await loadTasksIntoState({ readOnly, allowDuringPreparation });
    if (isActivitiesEnabled()) {
        await loadActivitiesState();
        await loadRunningActivity();
    }
}

function triggerPreparedSync(options) {
    if (isStoragePreparationPending?.()) {
        return Promise.resolve();
    }
    return options === undefined ? triggerSync() : triggerSync(options);
}

/**
 * Initialize storage and boot the main app UI.
 * @param {string} roomCode
 */
async function bootRoom(roomCode) {
    destroyUnscheduledList();
    if (appLifecycleAbortController) {
        appLifecycleAbortController.abort();
    }
    if (roomSessionLifecycle) {
        await roomSessionLifecycle.stop();
        roomSessionLifecycle = null;
    }
    await waitForUnscheduledMoveSettlement();
    hydrateUnscheduledSequenceState(null);
    appLifecycleAbortController = new AbortController();
    const { signal } = appLifecycleAbortController;

    showMainApp(roomCode);
    let localHydrated = false;
    const taskEditing = initializeTaskEditing({
        roomCode,
        signal,
        readState: () =>
            getEditReadiness(
                getSyncStatus?.(),
                !localHydrated || isStoragePreparationPending?.() === true
            ),
        notify: showToast,
        retrySync: triggerPreparedSync,
        requestRetry: () => requestRetry()
    });
    const requestRetry = initializeManualSync({
        signal,
        notify: showToast,
        triggerSync: triggerPreparedSync,
        getSyncStatus,
        renderStatus: updateSyncStatusUI,
        retryStartup: () => startupRetry.retry(),
        retryAudit: () => taskEditing.retry(),
        isPreparing: () => !localHydrated || isStoragePreparationPending?.() === true
    });
    const recoveryUI = initializeRecoveryUI({
        signal,
        openSession: (options) => createStorageRecoverySession({ ...options, signal }),
        notify: showToast,
        onChange: () => roomSessionLifecycle.refreshFromStorage({ requireFreshRead: true })
    });
    const { handleRecoveryRequired, handleContractUpdateRequired } = createContractSafetyActions({
        openRecovery: recoveryUI.open
    });

    // Initialize storage (with optional CouchDB sync)
    const couchDbUrl = COUCHDB_URL || null;
    const storageRoomCode = getStorageRoomCode(roomCode);
    const remoteUrl = couchDbUrl ? `${couchDbUrl}/fortudo-${storageRoomCode}` : null;
    const deferredStoragePreparation = remoteUrl
        ? await prepareStorage(storageRoomCode, {}, remoteUrl, {
              deferCompletion: true,
              deferInitialSync: true
          })
        : null;
    if (!remoteUrl) {
        await prepareStorage(storageRoomCode, {}, remoteUrl);
    }
    const initialStorageCompletion = deferredStoragePreparation?.complete() || null;
    initialStorageCompletion?.catch(() => {});

    // Settings must reload with every state rebuild so a fresh client observes
    // remotely pulled feature flags before deciding which state domains to load.
    await loadAppState({ readOnly: Boolean(deferredStoragePreparation) });
    localHydrated = !deferredStoragePreparation;
    taskEditing.refresh();
    void (async () => {
        const activitiesEnabled = isActivitiesEnabled();
        await maybeShowWhatsNew({ announcementEnabled: WHATS_NEW_ANNOUNCEMENT_ENABLED });
        await maybeShowOnboarding({ activitiesEnabled, signal });
    })();

    // Create each UI action set once per room session.
    const scheduledTaskEventCallbacks = createScheduledTaskCallbacks();
    const unscheduledActions = createUnscheduledTaskActions();
    refreshTaskDisplays = () => {
        const todaysScheduledTasks = getTodaysScheduledTasks();
        renderTasks(todaysScheduledTasks, scheduledTaskEventCallbacks);
        renderUnscheduledList();
        renderTodayActivities(isActivitiesEnabled());
        refreshActiveTaskColor(todaysScheduledTasks);
        refreshCurrentGapHighlight();
        renderActiveInsightsView();
    };
    const refreshAppUI = () => {
        refreshDomUI();
        taskEditing.restoreDraft();
    };
    const renderInsights = () =>
        renderInsightsView({
            tasks: getTaskState(),
            activityRenderOptions: getActivityRenderOptions(),
            now: new Date()
        });

    const appCallbacks = createActivityAppCallbacks({
        getActivitiesEnabled: () => isActivitiesEnabled(),
        refreshUI: refreshAppUI,
        resetAllConfirmingDeleteFlags,
        focusTaskDescriptionInput,
        resetTaskFormPreviewState,
        initializeTaskTypeToggle,
        handleTaskSubmit: async (taskFormElement) => {
            const taskData = extractTaskFormData(taskFormElement);
            if (!taskData) {
                focusTaskDescriptionInput();
                return;
            }
            const overlapEl = document.getElementById('overlap-warning');
            const matchesReviewedOverlap = getReviewedOverlap(overlapEl);
            await handleAddTaskProcess(taskFormElement, taskData, {
                matchesReviewedOverlap
            });
        }
    });

    roomSessionLifecycle = createRoomSessionLifecycle({
        loadAppState,
        refreshUI: refreshAppUI,
        getActivitiesEnabled: () => isActivitiesEnabled(),
        syncRestoredRunningTimer,
        syncRunningTimerDisplay,
        getTaskState,
        refreshActiveTaskColor,
        refreshSavedOverlaps,
        refreshCurrentGapHighlight,
        refreshStartTimeField,
        getRunningActivity,
        isPersistenceAllowed,
        isStoragePreparationPending,
        stopTimerAt,
        deleteCompletedUnscheduledTasks,
        rolloverPriorDayScheduledTasks,
        showToast,
        onSyncStatusChange,
        onSyncDataChange,
        getSyncStatus,
        onRecoveryRequired: handleRecoveryRequired,
        onUpdateRequired: handleContractUpdateRequired,
        updateSyncStatusUI: (status) => {
            updateSyncStatusUI(status);
            taskEditing.refresh();
        },
        triggerSync: triggerPreparedSync,
        logger
    });

    // Initialize event listeners
    const taskFormElement = getTaskFormElement();
    if (!taskFormElement) logger.error('CRITICAL: app.js could not find #task-form element.');

    // Wire up end time hint and overlap warning for the add task form
    if (taskFormElement) {
        const startTimeInput = taskFormElement.querySelector('input[name="start-time"]');
        const hoursInput = taskFormElement.querySelector('input[name="duration-hours"]');
        const minutesInput = taskFormElement.querySelector('input[name="duration-minutes"]');
        const hintElement = document.getElementById('end-time-hint');
        if (startTimeInput && hoursInput && minutesInput && hintElement) {
            setupEndTimeHint(startTimeInput, hoursInput, minutesInput, hintElement);
        }

        const overlapWarning = document.getElementById('overlap-warning');
        const addTaskBtn = document.getElementById('add-task-btn');
        if (startTimeInput && hoursInput && minutesInput && overlapWarning && addTaskBtn) {
            setupOverlapWarning(
                startTimeInput,
                hoursInput,
                minutesInput,
                overlapWarning,
                addTaskBtn,
                () => getTaskState().filter((t) => t.type === 'scheduled'),
                {
                    shouldWarn: () => {
                        const selectedTaskType = taskFormElement?.querySelector(
                            'input[name="task-type"]:checked'
                        );
                        return (
                            selectedTaskType instanceof HTMLInputElement &&
                            selectedTaskType.value !== 'activity'
                        );
                    },
                    defaultButtonHTML: '<i class="fa-regular fa-plus mr-2"></i>Add Task',
                    defaultButtonClasses: addTaskBtn.className,
                    overlapButtonHTML:
                        '<i class="fa-solid fa-triangle-exclamation mr-2"></i>Reschedule',
                    overlapButtonClasses: addTaskBtn.className
                        .replace(/bg-teal-500\/30/g, 'bg-amber-500/30')
                        .replace(/border-teal-400\/60/g, 'border-amber-400/60')
                        .replace(/text-teal-200/g, 'text-amber-200')
                        .replace(/hover:bg-teal-500\/40/g, 'hover:bg-amber-500/40')
                }
            );
        }

        if (isActivitiesEnabled()) {
            const categoryRow = document.getElementById('category-dropdown-row');
            const categorySelect = document.getElementById('category-select');
            if (categoryRow && categorySelect instanceof HTMLSelectElement) {
                categoryRow.classList.remove('hidden');
                initializeCategoryDropdownListener();
                refreshTaxonomyUI();
            }
        }
    }

    initializePageEventListeners(appCallbacks, taskFormElement);
    initializeTaskTypeToggle();
    initializeActivityUi({
        signal,
        refreshUI: refreshAppUI,
        refreshTaskDisplays,
        getActivitiesEnabled: () => isActivitiesEnabled(),
        renderInsights
    });
    initializeActivitiesViewToggle({
        isActivitiesEnabled: () => isActivitiesEnabled(),
        renderInsights
    });
    startRealTimeClock();
    mountUnscheduledList({
        readView: getUnscheduledView,
        moveTask: moveUnscheduledTask,
        actions: unscheduledActions,
        getRunningActivity,
        showError: showToast
    });
    initializeModalEventListeners(unscheduledActions);
    initializeClearTasksHandlers();
    roomSessionLifecycle.start({ signal });
    if (!deferredStoragePreparation) {
        await roomSessionLifecycle.stopStaleRunningTimerIfNeeded();
    }

    // Initial render
    refreshTaskDisplays();
    const restoredRunningActivity = isActivitiesEnabled() ? getRunningActivity() : null;
    if (restoredRunningActivity) {
        syncRestoredRunningTimer(isActivitiesEnabled());

        const activityToggle = document.getElementById('activity-toggle-option');
        if (activityToggle) {
            activityToggle.classList.add('ring-2', 'ring-sky-400/50');
            setTimeout(() => {
                activityToggle.classList.remove('ring-2', 'ring-sky-400/50');
            }, 3000);
        }
    }

    const startupRetry = createStartupRetry({
        signal,
        notify: showToast,
        requestRetry,
        enqueue: (run) => roomBootQueue.enqueue(run),
        retry: () => finishRemoteStoragePreparation(),
        readState: () => getEditReadiness(getSyncStatus?.(), isStoragePreparationPending?.())
    });
    const finishRemoteStoragePreparation = async (
        completion = deferredStoragePreparation?.complete()
    ) => {
        if (!completion) return;
        let preparationCompleted = false;
        try {
            await completion;
            preparationCompleted = true;
            if (signal.aborted) return;
            await roomSessionLifecycle.refreshFromStorage({
                restoreRunningTimer: true,
                readOnly: true,
                requireFreshRead: true
            });
            if (signal.aborted) return;
            deferredStoragePreparation.markStopReady();
            await waitForQueuedTimerStops();
            await roomSessionLifecycle.refreshFromStorage({
                allowDuringPreparation: true,
                readOnly: isPersistenceAllowed?.() === false
            });
            if (signal.aborted) return;
            deferredStoragePreparation.markHydrated();
            localHydrated = true;
            taskEditing.refresh();
            const staleStopResult = await roomSessionLifecycle.stopStaleRunningTimerIfNeeded();
            if (staleStopResult?.success) {
                await roomSessionLifecycle.refreshFromStorage();
            }
            void triggerPreparedSync().catch((error) =>
                logger.error('Background sync failed:', error)
            );
            return true;
        } catch (error) {
            if (signal.aborted) return;
            if (preparationCompleted) {
                deferredStoragePreparation.markFailed();
            }
            logger.error('Failed to complete remote storage preparation:', error);
            taskEditing.refresh();
            return false;
        }
    };

    const suggested = getSuggestedFormStartTime();
    logger.debug('initAndBootApp - getSuggestedFormStartTime() returned:', suggested);
    updateStartTimeField(suggested, true);

    focusTaskDescriptionInput();

    await openSettingsAfterActivitiesReloadIfNeeded({
        waitForIdleSync,
        renderContent: () =>
            renderSettingsContent({
                onTaxonomyChanged: () => {
                    refreshTaxonomyUI();
                }
            })
    });

    const preparationCompleted = await finishRemoteStoragePreparation(initialStorageCompletion);
    if (preparationCompleted === false) startupRetry.showFailure();
    taskEditing.restoreDraft();
    if (!signal.aborted)
        void recoveryUI.resume().catch(() => logger.warn('Recovery review could not resume.'));
}

function initAndBootApp(roomCode) {
    return roomBootQueue.enqueue(() => bootRoom(roomCode));
}

/** @returns {Promise<void>} Resolves after showing room entry or booting the active room. */
export async function startApp() {
    renderCopyrightYear();

    registerServiceWorker({
        onUpdateAvailable: (activate) => {
            showToast('New version available', {
                theme: 'violet',
                dedupeKey: 'app-update',
                action: { label: 'Reload', onClick: activate }
            });
        }
    });

    // App data lives entirely in IndexedDB; ask the browser not to evict it
    // (matters most for installed PWAs on Safari/iOS). Fire-and-forget.
    if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(() => {});
    }

    // Wire up room code badge click once (outside initAndBootApp to avoid accumulation)
    const roomCodeBadge = document.getElementById('room-code-badge');
    if (roomCodeBadge) {
        roomCodeBadge.addEventListener('click', () => {
            showRoomEntryScreen(initAndBootApp);
        });
    }

    initializeSettingsModalListeners(() => {
        renderSettingsContent({
            onTaxonomyChanged: () => {
                refreshTaxonomyUI();
            }
        });
    });

    const activeRoom = getActiveRoom();
    if (!activeRoom) {
        showRoomEntryScreen(initAndBootApp);
        return;
    }
    await initAndBootApp(activeRoom);
}

document.addEventListener('DOMContentLoaded', startApp);
