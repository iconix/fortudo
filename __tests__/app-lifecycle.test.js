/**
 * @jest-environment jsdom
 */

import { createRoomSessionLifecycle } from '../public/js/app-lifecycle.js';

describe('app room/session lifecycle', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date('2026-04-21T23:59:58'));
        document.body.innerHTML = '<div id="sync-status-text"></div>';
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    function createLifecycle(overrides = {}) {
        const deps = {
            loadAppState: jest.fn(async () => {}),
            refreshUI: jest.fn(),
            getActivitiesEnabled: jest.fn(() => true),
            syncRestoredRunningTimer: jest.fn(),
            syncRunningTimerDisplay: jest.fn(),
            getTaskState: jest.fn(() => []),
            refreshActiveTaskColor: jest.fn(),
            refreshSavedOverlaps: jest.fn(),
            refreshCurrentGapHighlight: jest.fn(),
            refreshStartTimeField: jest.fn(),
            getRunningActivity: jest.fn(() => null),
            isPersistenceAllowed: jest.fn(() => true),
            isStoragePreparationPending: jest.fn(() => false),
            stopTimerAt: jest.fn(async () => ({ success: true })),
            deleteCompletedUnscheduledTasks: jest.fn(() => ({ success: true, tasksDeleted: 0 })),
            rolloverPriorDayScheduledTasks: jest.fn(() => ({
                success: true,
                tasksMoved: 0,
                message: 'No unfinished scheduled tasks to move.'
            })),
            showToast: jest.fn(),
            syncTimerFormState: jest.fn(),
            refreshTaskDisplays: jest.fn(),
            onSyncStatusChange: jest.fn(() => jest.fn()),
            onSyncDataChange: jest.fn(() => jest.fn()),
            updateSyncStatusUI: jest.fn(),
            triggerSync: jest.fn(async () => {}),
            logger: {
                error: jest.fn()
            },
            ...overrides
        };

        return {
            deps,
            lifecycle: createRoomSessionLifecycle(deps)
        };
    }

    test('dedupes overlapping storage refreshes without restoring the activity form', async () => {
        let resolveLoadAppState;
        const pendingLoadAppState = new Promise((resolve) => {
            resolveLoadAppState = resolve;
        });
        const { deps, lifecycle } = createLifecycle({
            loadAppState: jest.fn(() => pendingLoadAppState)
        });

        const firstRefresh = lifecycle.refreshFromStorage();
        const secondRefresh = lifecycle.refreshFromStorage();

        expect(deps.loadAppState).toHaveBeenCalledTimes(1);

        resolveLoadAppState();
        await firstRefresh;
        await secondRefresh;

        expect(deps.refreshUI).toHaveBeenCalledTimes(1);
        expect(deps.syncRestoredRunningTimer).not.toHaveBeenCalled();
        expect(deps.refreshActiveTaskColor).toHaveBeenCalledWith([]);
        expect(deps.refreshCurrentGapHighlight).toHaveBeenCalledTimes(1);
    });

    test('runs a queued preparation-write refresh after an in-flight read-only refresh', async () => {
        let resolveReadOnlyLoad;
        const pendingReadOnlyLoad = new Promise((resolve) => {
            resolveReadOnlyLoad = resolve;
        });
        const { deps, lifecycle } = createLifecycle({
            loadAppState: jest
                .fn()
                .mockReturnValueOnce(pendingReadOnlyLoad)
                .mockResolvedValueOnce(undefined)
        });

        const readOnlyRefresh = lifecycle.refreshFromStorage({ readOnly: true });
        const normalizationRefresh = lifecycle.refreshFromStorage({
            allowDuringPreparation: true
        });
        resolveReadOnlyLoad();
        await Promise.all([readOnlyRefresh, normalizationRefresh]);

        expect(deps.loadAppState).toHaveBeenNthCalledWith(1, {
            readOnly: true,
            allowDuringPreparation: false
        });
        expect(deps.loadAppState).toHaveBeenNthCalledWith(2, {
            readOnly: false,
            allowDuringPreparation: true
        });
    });

    test('queues a fresh read barrier behind an older in-flight read-only refresh', async () => {
        let resolveOldRead;
        const oldRead = new Promise((resolve) => {
            resolveOldRead = resolve;
        });
        const { deps, lifecycle } = createLifecycle({
            loadAppState: jest.fn().mockReturnValueOnce(oldRead).mockResolvedValueOnce(undefined)
        });

        const prePullRefresh = lifecycle.refreshFromStorage({ readOnly: true });
        const postPullRefresh = lifecycle.refreshFromStorage({
            readOnly: true,
            requireFreshRead: true
        });
        resolveOldRead();
        await Promise.all([prePullRefresh, postPullRefresh]);

        expect(deps.loadAppState).toHaveBeenCalledTimes(2);
        expect(deps.loadAppState).toHaveBeenNthCalledWith(2, {
            readOnly: true,
            allowDuringPreparation: false
        });
    });

    test('drains an active refresh and its queued fresh pass before lifecycle stop settles', async () => {
        let resolveOldRead;
        const oldRead = new Promise((resolve) => {
            resolveOldRead = resolve;
        });
        const { deps, lifecycle } = createLifecycle({
            loadAppState: jest.fn().mockReturnValueOnce(oldRead).mockResolvedValueOnce(undefined)
        });
        lifecycle.refreshFromStorage({ readOnly: true });
        lifecycle.refreshFromStorage({ readOnly: true, requireFreshRead: true });

        let stopSettled = false;
        const stopping = lifecycle.stop().then(() => {
            stopSettled = true;
        });
        await Promise.resolve();
        expect(stopSettled).toBe(false);

        resolveOldRead();
        await stopping;

        expect(deps.loadAppState).toHaveBeenCalledTimes(2);
        expect(stopSettled).toBe(true);
    });

    test('restores running timer form state on the first synced event only', async () => {
        let syncStatusCallback;
        const { deps, lifecycle } = createLifecycle({
            onSyncStatusChange: jest.fn((callback) => {
                syncStatusCallback = callback;
                return jest.fn();
            })
        });

        const abortController = new AbortController();
        lifecycle.start({ signal: abortController.signal });

        syncStatusCallback('synced');
        await Promise.resolve();
        await Promise.resolve();

        syncStatusCallback('synced');
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.syncRestoredRunningTimer).toHaveBeenCalledTimes(1);
        expect(deps.syncRestoredRunningTimer).toHaveBeenCalledWith(true);
    });

    test('does not refresh storage again for a later no-op synced event', async () => {
        let syncStatusCallback;
        const { deps, lifecycle } = createLifecycle({
            onSyncStatusChange: jest.fn((callback) => {
                syncStatusCallback = callback;
                return jest.fn();
            })
        });

        const abortController = new AbortController();
        lifecycle.start({ signal: abortController.signal });

        syncStatusCallback('synced');
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        deps.syncRestoredRunningTimer.mockClear();
        deps.syncRunningTimerDisplay.mockClear();

        syncStatusCallback('synced');
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.loadAppState).toHaveBeenCalledTimes(1);
        expect(deps.syncRestoredRunningTimer).not.toHaveBeenCalled();
        expect(deps.syncRunningTimerDisplay).not.toHaveBeenCalled();
    });

    test('refreshes storage when sync reports pulled data after the initial sync', async () => {
        let syncStatusCallback;
        let syncDataCallback;
        const { deps, lifecycle } = createLifecycle({
            onSyncStatusChange: jest.fn((callback) => {
                syncStatusCallback = callback;
                return jest.fn();
            }),
            onSyncDataChange: jest.fn((callback) => {
                syncDataCallback = callback;
                return jest.fn();
            })
        });

        const abortController = new AbortController();
        lifecycle.start({ signal: abortController.signal });

        syncStatusCallback('synced');
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        deps.loadAppState.mockClear();
        deps.syncRestoredRunningTimer.mockClear();
        deps.syncRunningTimerDisplay.mockClear();

        syncStatusCallback('synced');
        syncDataCallback();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.loadAppState).toHaveBeenCalledTimes(1);
        expect(deps.syncRestoredRunningTimer).not.toHaveBeenCalled();
        expect(deps.syncRunningTimerDisplay).toHaveBeenCalledWith(true);
    });

    test('preserves timer restoration when synced arrives during a data refresh', async () => {
        let syncStatusCallback;
        let syncDataCallback;
        let releaseLoad;
        const pendingLoad = new Promise((resolve) => {
            releaseLoad = resolve;
        });
        const { deps, lifecycle } = createLifecycle({
            loadAppState: jest.fn(() => pendingLoad),
            onSyncStatusChange: jest.fn((callback) => {
                syncStatusCallback = callback;
                return jest.fn();
            }),
            onSyncDataChange: jest.fn((callback) => {
                syncDataCallback = callback;
                return jest.fn();
            })
        });
        const abortController = new AbortController();
        lifecycle.start({ signal: abortController.signal });

        syncDataCallback();
        syncStatusCallback('synced');
        await Promise.resolve();
        expect(deps.syncRestoredRunningTimer).not.toHaveBeenCalled();

        releaseLoad();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.loadAppState).toHaveBeenCalledTimes(2);
        expect(deps.syncRestoredRunningTimer).toHaveBeenCalledTimes(1);
        expect(deps.syncRestoredRunningTimer).toHaveBeenCalledWith(true);
        expect(deps.syncRestoredRunningTimer.mock.invocationCallOrder[0]).toBeGreaterThan(
            deps.loadAppState.mock.invocationCallOrder[1]
        );
    });

    test('stops a stale restored timer at the midnight after it started', async () => {
        jest.setSystemTime(new Date('2026-04-23T09:00:00'));
        const startDateTime = '2026-04-21T23:30:00.000Z';
        const expectedBoundary = new Date(startDateTime);
        expectedBoundary.setHours(24, 0, 0, 0);
        const { deps, lifecycle } = createLifecycle({
            getRunningActivity: jest.fn(() => ({
                description: 'Stale restored timer',
                startDateTime
            }))
        });

        await lifecycle.stopStaleRunningTimerIfNeeded();

        expect(deps.stopTimerAt).toHaveBeenCalledWith(expectedBoundary.toISOString());
    });

    test('does not automatically stop a stale timer before persistence is allowed', async () => {
        jest.setSystemTime(new Date('2026-04-23T09:00:00'));
        const { deps, lifecycle } = createLifecycle({
            isPersistenceAllowed: jest.fn(() => false),
            getRunningActivity: jest.fn(() => ({
                description: 'Stale restored timer',
                startDateTime: '2026-04-21T23:30:00.000Z'
            }))
        });

        await lifecycle.stopStaleRunningTimerIfNeeded();

        expect(deps.stopTimerAt).not.toHaveBeenCalled();
    });

    test('does not automatically stop a stale timer before initial hydration', async () => {
        jest.setSystemTime(new Date('2026-04-23T09:00:00'));
        const { deps, lifecycle } = createLifecycle({
            isStoragePreparationPending: jest.fn(() => true),
            getRunningActivity: jest.fn(() => ({
                description: 'Stale restored timer',
                startDateTime: '2026-04-21T23:30:00.000Z'
            }))
        });

        await lifecycle.stopStaleRunningTimerIfNeeded();

        expect(deps.stopTimerAt).not.toHaveBeenCalled();
    });

    test('wires sync status updates and refreshes after sync completion', async () => {
        let syncStatusCallback;
        const unsubscribe = jest.fn();
        const { deps, lifecycle } = createLifecycle({
            onSyncStatusChange: jest.fn((callback) => {
                syncStatusCallback = callback;
                return unsubscribe;
            })
        });

        const abortController = new AbortController();
        lifecycle.start({ signal: abortController.signal });

        deps.loadAppState.mockClear();
        syncStatusCallback('synced');
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.updateSyncStatusUI).toHaveBeenCalledWith('synced');
        expect(deps.loadAppState).toHaveBeenCalledTimes(1);

        lifecycle.stop();
        expect(unsubscribe).toHaveBeenCalledTimes(1);
    });

    test('refreshes from storage on visibility changes and triggers sync on focus', async () => {
        const { deps, lifecycle } = createLifecycle();
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });

        deps.loadAppState.mockClear();
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.loadAppState).toHaveBeenCalledTimes(1);

        window.dispatchEvent(new Event('focus'));
        await Promise.resolve();

        expect(deps.triggerSync).toHaveBeenCalledWith({ respectCooldown: true });
    });

    test('syncs without cooldown on reconnect and removes the listener after abort', async () => {
        const { deps, lifecycle } = createLifecycle();
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });

        window.dispatchEvent(new Event('online'));
        await Promise.resolve();
        expect(deps.triggerSync).toHaveBeenCalledWith({
            respectCooldown: false,
            retryAfterInFlightFailure: true
        });

        deps.triggerSync.mockClear();
        abortController.abort();
        window.dispatchEvent(new Event('online'));
        await Promise.resolve();
        expect(deps.triggerSync).not.toHaveBeenCalled();
    });

    test('logs reconnect sync rejections without an unhandled rejection', async () => {
        const reconnectError = new Error('reconnect failed');
        const { deps, lifecycle } = createLifecycle({
            triggerSync: jest.fn(() => Promise.reject(reconnectError))
        });
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });
        window.dispatchEvent(new Event('online'));
        await Promise.resolve();
        await Promise.resolve();

        expect(deps.logger.error).toHaveBeenCalledWith(
            'Failed to sync tasks after reconnect:',
            reconnectError
        );
    });

    test('runs the clock tick loop and stops a running timer at midnight', async () => {
        const currentTime = new Date('2026-04-21T23:59:59');
        jest.setSystemTime(currentTime);
        const expectedBoundary = new Date('2026-04-22T00:00:00');
        expectedBoundary.setHours(0, 0, 0, 0);

        const { deps, lifecycle } = createLifecycle({
            getRunningActivity: jest.fn(() => ({
                description: 'Running timer',
                startDateTime: '2026-04-21T23:30:00.000Z'
            }))
        });
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });
        deps.loadAppState.mockClear();
        deps.refreshUI.mockClear();
        deps.syncRestoredRunningTimer.mockClear();
        deps.syncTimerFormState.mockClear();
        deps.refreshTaskDisplays.mockClear();

        await jest.advanceTimersByTimeAsync(1000);
        await Promise.resolve();

        expect(deps.stopTimerAt).toHaveBeenCalledWith(expectedBoundary.toISOString());
        expect(deps.loadAppState).toHaveBeenCalledTimes(1);
        expect(deps.refreshUI).toHaveBeenCalledTimes(1);
        expect(deps.syncRestoredRunningTimer).not.toHaveBeenCalled();
        expect(deps.syncTimerFormState).not.toHaveBeenCalled();
        expect(deps.refreshTaskDisplays).not.toHaveBeenCalled();
        expect(deps.refreshStartTimeField).toHaveBeenCalledTimes(1);
    });

    test.each([1, 2, 4])(
        'a timer stops at its first midnight after sleeping %i days',
        async (days) => {
            const started = new Date(2026, 3, 21, 23, 30);
            jest.setSystemTime(started);
            const { deps, lifecycle } = createLifecycle({
                getRunningActivity: () => ({ startDateTime: started.toISOString() })
            });
            const lifetime = new AbortController();
            try {
                lifecycle.start({ signal: lifetime.signal });
                jest.setSystemTime(new Date(2026, 3, 21 + days, 9));
                await jest.advanceTimersByTimeAsync(1000);
                expect(deps.stopTimerAt.mock.calls).toEqual([
                    [new Date(2026, 3, 22).toISOString()]
                ]);
            } finally {
                lifetime.abort();
            }
        }
    );

    test('defers midnight mutations until initial hydration is complete', async () => {
        jest.setSystemTime(new Date('2026-04-21T23:59:59'));
        let preparationPending = true;
        const { deps, lifecycle } = createLifecycle({
            isStoragePreparationPending: jest.fn(() => preparationPending),
            getRunningActivity: jest.fn(() => ({
                description: 'Running timer',
                startDateTime: '2026-04-21T23:30:00.000Z'
            }))
        });
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });
        await jest.advanceTimersByTimeAsync(1000);

        expect(deps.stopTimerAt).not.toHaveBeenCalled();
        expect(deps.deleteCompletedUnscheduledTasks).not.toHaveBeenCalled();
        expect(deps.rolloverPriorDayScheduledTasks).not.toHaveBeenCalled();

        expect(deps.refreshSavedOverlaps).toHaveBeenCalledTimes(1);
        preparationPending = false;
        await jest.advanceTimersByTimeAsync(1000);

        expect(deps.stopTimerAt).toHaveBeenCalledTimes(1);
        expect(deps.deleteCompletedUnscheduledTasks).toHaveBeenCalledTimes(1);
        expect(deps.rolloverPriorDayScheduledTasks).toHaveBeenCalledTimes(1);
    });

    test('clears completed unscheduled tasks when the local date changes', async () => {
        jest.setSystemTime(new Date('2026-04-21T23:59:59'));
        const { deps, lifecycle } = createLifecycle({
            deleteCompletedUnscheduledTasks: jest.fn(() => ({
                success: true,
                tasksDeleted: 2
            }))
        });
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });
        deps.loadAppState.mockClear();
        deps.refreshUI.mockClear();

        await jest.advanceTimersByTimeAsync(1000);

        expect(deps.deleteCompletedUnscheduledTasks).toHaveBeenCalledTimes(1);
        expect(deps.loadAppState).toHaveBeenCalledTimes(1);
        expect(deps.refreshUI).toHaveBeenCalledTimes(1);
    });

    test('moves stale incomplete scheduled tasks and shows a toast when the local date changes', async () => {
        jest.setSystemTime(new Date('2026-04-21T23:59:59'));
        const { deps, lifecycle } = createLifecycle({
            rolloverPriorDayScheduledTasks: jest.fn(() => ({
                success: true,
                tasksMoved: 2,
                message: '2 unfinished scheduled tasks moved to backlog.'
            }))
        });
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });
        deps.loadAppState.mockClear();
        deps.refreshUI.mockClear();

        await jest.advanceTimersByTimeAsync(1000);

        expect(deps.rolloverPriorDayScheduledTasks).toHaveBeenCalledTimes(1);
        expect(deps.loadAppState).toHaveBeenCalledTimes(1);
        expect(deps.refreshUI).toHaveBeenCalledTimes(1);
        expect(deps.showToast).toHaveBeenCalledWith(
            '2 unfinished scheduled tasks moved to backlog.',
            {
                theme: 'teal'
            }
        );
    });

    test('stops rollover and refreshes durable state when cleanup persistence fails', async () => {
        jest.setSystemTime(new Date('2026-04-21T23:59:59'));
        const { deps, lifecycle } = createLifecycle({
            deleteCompletedUnscheduledTasks: jest.fn(async () => ({
                success: false,
                persistenceFailed: true,
                stateReconciled: true,
                reason: 'Tasks were reloaded from local storage.'
            }))
        });
        const abortController = new AbortController();

        lifecycle.start({ signal: abortController.signal });
        deps.loadAppState.mockClear();
        deps.refreshUI.mockClear();

        await jest.advanceTimersByTimeAsync(1000);

        expect(deps.rolloverPriorDayScheduledTasks).not.toHaveBeenCalled();
        expect(deps.loadAppState).toHaveBeenCalledTimes(1);
        expect(deps.refreshUI).toHaveBeenCalledTimes(1);
        expect(deps.showToast).toHaveBeenCalledWith('Tasks were reloaded from local storage.', {
            theme: 'rose'
        });
    });
});
