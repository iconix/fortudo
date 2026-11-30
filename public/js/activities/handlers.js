import { showAlert } from '../modal-manager.js';
import { showToast } from '../toast-manager.js';
import { extractActivityFormData, extractActivityEditFormData } from './form-utils.js';
import {
    addActivity,
    editActivity,
    removeActivity,
    startTimerReplacingCurrent,
    startTimerReplacingCurrentAt,
    stopTimerAt,
    getRunningActivity
} from './manager.js';
import {
    runTimerTransitionWhenReady,
    runTimerStopWhenReady,
    waitForStoragePreparation
} from '../storage.js';
import { consumeUnscheduledTask } from '../tasks/manager.js';
import { consumeActivitySmokeFailure } from './smoke-hooks.js';
import { onActivityCreated, onActivityEdited, onActivityDeleted } from '../app-coordinator.js';
import { logger } from '../utils.js';

async function consumeSourceTaskIfPresent(activity) {
    if (!activity?.sourceTaskId) return null;

    const result = await consumeUnscheduledTask(activity.sourceTaskId);
    if (!result.success) {
        showAlert(
            result.reason || 'Activity saved, but its source task could not be removed.',
            'teal'
        );
    }
    return result;
}

function resolveActivityPayload(activityDataOrForm) {
    if (!(activityDataOrForm instanceof HTMLFormElement)) {
        return activityDataOrForm;
    }

    return activityDataOrForm.dataset.activityEdit === 'true'
        ? extractActivityEditFormData(activityDataOrForm)
        : extractActivityFormData(activityDataOrForm);
}

async function reportActivityWrite(write, onSuccess, successMessage, failureMessage) {
    let result;
    try {
        result = await write();
    } catch {
        result = { success: false };
    }
    if (!result.success) {
        const reason = result.reason || failureMessage;
        showAlert(reason, 'sky');
        return { success: false, reason };
    }
    onSuccess({ activity: result.activity });
    showToast(successMessage, { theme: 'sky' });
    return result;
}

export async function handleAddActivity(activityDataOrForm) {
    const data = resolveActivityPayload(activityDataOrForm);
    if (!data) return;
    return reportActivityWrite(
        () => {
            if (consumeActivitySmokeFailure('manual-add'))
                throw new Error('Smoke forced manual activity add failure.');
            return addActivity(data);
        },
        onActivityCreated,
        'Activity logged.',
        'Could not log activity.'
    );
}

export async function handleSaveActivityEdit(activityId, updatesOrForm) {
    const updates = resolveActivityPayload(updatesOrForm);
    if (!updates) return;
    return reportActivityWrite(
        () => editActivity(activityId, updates),
        onActivityEdited,
        'Activity updated.',
        'Could not update activity.'
    );
}

export function handleDeleteActivity(activityId) {
    return reportActivityWrite(
        () => removeActivity(activityId),
        onActivityDeleted,
        'Activity deleted.',
        'Could not delete activity.'
    );
}

function timerIdentity(timer) {
    return timer ? `${timer.id || ''}|${timer.startDateTime || ''}` : null;
}

export async function handleStartTimer(timerData) {
    const requestedTransitionDateTime = new Date().toISOString();
    const requestedTimer = getRunningActivity();
    const requestedTimerIdentity = timerIdentity(requestedTimer);
    let queuedDuringPreparation = false;
    try {
        const result = await runTimerTransitionWhenReady(async (storageOptions) => {
            queuedDuringPreparation = storageOptions.allowDuringPreparation;
            const currentTimer = getRunningActivity();
            const currentTimerIdentity = timerIdentity(currentTimer);
            const previouslyRunningTimerWasStopped =
                requestedTimerIdentity !== null && currentTimerIdentity === null;
            if (
                currentTimerIdentity !== requestedTimerIdentity &&
                !previouslyRunningTimerWasStopped
            ) {
                return { success: false, timerChanged: true };
            }
            return storageOptions.allowDuringPreparation
                ? startTimerReplacingCurrentAt(
                      timerData,
                      requestedTransitionDateTime,
                      storageOptions
                  )
                : startTimerReplacingCurrent(timerData);
        });
        if (result?.timerChanged) {
            const reason = 'The running timer changed while syncing.';
            showAlert(`${reason} Review the current timer before starting the next one.`, 'sky');
            return { success: false, reason };
        }
        if (result?.stoppedActivity) {
            if (queuedDuringPreparation) {
                await waitForStoragePreparation();
            }
            await consumeSourceTaskIfPresent(result.stoppedActivity);
            onActivityCreated({ activity: result.stoppedActivity });
        }

        if (!result?.success) {
            showAlert(result?.reason || 'Could not start timer.', 'sky');
            return {
                success: false,
                reason: result?.reason || 'Could not start timer.'
            };
        }

        showToast('Timer started.', { theme: 'sky' });
        return result;
    } catch (error) {
        logger.error('Failed to start timer:', error);
        showAlert('Could not start timer.', 'sky');
        return { success: false, reason: 'Could not start timer.' };
    }
}

export async function handleStopTimer() {
    const requestedEndDateTime = new Date().toISOString();
    const requestedTimer = getRunningActivity();
    const requestedTimerIdentity = timerIdentity(requestedTimer);
    let result;
    try {
        result = await runTimerStopWhenReady(async (storageOptions) => {
            const currentTimer = getRunningActivity();
            if (!currentTimer && requestedTimerIdentity) {
                return { success: true, activity: null, alreadyStopped: true };
            }
            const currentTimerIdentity = timerIdentity(currentTimer);
            if (currentTimerIdentity !== requestedTimerIdentity) {
                return { success: false, timerChanged: true };
            }
            return storageOptions.allowDuringPreparation
                ? stopTimerAt(requestedEndDateTime, storageOptions)
                : stopTimerAt(requestedEndDateTime);
        });
    } catch {
        showAlert('Could not stop timer.', 'sky');
        return { success: false, reason: 'Could not stop timer.' };
    }

    if (result?.timerChanged) {
        const reason = 'The running timer changed while syncing.';
        showAlert(`${reason} Review the current timer before stopping it.`, 'sky');
        return { success: false, reason };
    }

    if (!result?.success) {
        showAlert(result?.reason || 'Could not stop timer.', 'sky');
        return {
            success: false,
            reason: result?.reason || 'Could not stop timer.'
        };
    }

    if (result.activity) {
        await waitForStoragePreparation();
        await consumeSourceTaskIfPresent(result.activity);
        onActivityCreated({ activity: result.activity });
    }
    showToast('Timer stopped.', { theme: 'sky' });
    return result;
}
