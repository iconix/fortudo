import {
    getTaskById,
    setTaskInlineEditing,
    deleteUnscheduledTask,
    scheduleUnscheduledTask,
    confirmScheduleUnscheduledTask,
    updateUnscheduledTask,
    toggleUnscheduledTaskCompleteState,
    getSuggestedStartTime
} from './manager.js';
import { showAlert, askConfirmation, showScheduleModal } from '../modal-manager.js';
import { showToast } from '../toast-manager.js';
import {
    populateUnscheduledTaskInlineEditForm,
    getUnscheduledTaskInlineFormData
} from './form-utils.js';
import { refreshUI } from '../dom-renderer.js';
import { getUnscheduledTaskListElement } from './unscheduled-renderer.js';
import { restoreEditTriggerFocus } from './form-interaction-state.js';
import { onTaskEdited, onTaskDeleted, onTaskScheduled } from '../app-coordinator.js';
import { calculateHoursAndMinutes, logger } from '../utils.js';
import { getThemeForTaskId, showInlineDeleteConfirmation } from './confirmation-helpers.js';
import { handleStartTimer } from '../activities/handlers.js';
import { syncTimerFormState } from '../activities/timer-ui.js';

function activateActivityMode() {
    const activityRadio = document.getElementById('activity');
    if (!(activityRadio instanceof HTMLInputElement) || activityRadio.checked) {
        return;
    }

    activityRadio.checked = true;
    activityRadio.dispatchEvent(new Event('change', { bubbles: true }));
    syncTimerFormState();
}

export function handleScheduleUnscheduledTask(taskId) {
    const task = getTaskById(taskId);
    if (task) {
        if (task.status === 'completed') {
            showAlert('This task is already completed and cannot be scheduled.', 'indigo');
            return;
        }
        showScheduleModal(
            task.description,
            calculateHoursAndMinutes(task.estDuration),
            taskId,
            getSuggestedStartTime()
        );
    } else logger.error(`Task to schedule not found: ${taskId}`);
}

export async function handleStartTimerFromUnscheduledTask(taskId) {
    const task = getTaskById(taskId);
    if (!task || task.type !== 'unscheduled') {
        logger.error(`Unscheduled task not found for timer start: ${taskId}`);
        return;
    }

    if (task.status === 'completed') {
        showAlert('This task is already completed and cannot be started as a timer.', 'indigo');
        return;
    }

    const result = await handleStartTimer({
        description: task.description,
        category: task.category || null,
        source: 'auto',
        sourceTaskId: task.id
    });

    if (result?.success) {
        activateActivityMode();
        refreshUI();
    }
}

export function handleEditUnscheduledTask(taskId) {
    const task = getTaskById(taskId);
    if (task && task.type === 'unscheduled') {
        const isEditing = !task.isEditingInline;
        setTaskInlineEditing(taskId, isEditing);
        if (isEditing) {
            populateUnscheduledTaskInlineEditForm(taskId, task);
        }
        refreshUI();
    } else {
        logger.error(`Unscheduled task not found for editing: ${taskId}`);
        showAlert('Could not find the task to edit.', 'rose');
    }
}

export async function handleDeleteUnscheduledTask(taskId, deleteButton) {
    logger.info(`Attempting to delete unscheduled task: ${taskId}`);
    const taskToDelete = getTaskById(taskId);
    if (!taskToDelete || taskToDelete.type !== 'unscheduled') {
        showAlert('Unscheduled task not found.', 'rose');
        return;
    }

    const result = await deleteUnscheduledTask(taskId, taskToDelete.confirmingDelete);
    if (result.success) {
        showToast(result.message || 'Task deleted.', { theme: 'rose' });
        onTaskDeleted({
            task: result.task || taskToDelete
        });
    } else if (result.requiresConfirmation) {
        if (!showInlineDeleteConfirmation(deleteButton)) refreshUI();
    } else if (result.reason) {
        showAlert(result.reason, 'rose');
        refreshUI();
    }
}

export async function handleConfirmScheduleTask(
    taskId,
    startTime,
    duration,
    matchesReviewedOverlap
) {
    const result = await scheduleUnscheduledTask(taskId, startTime, duration);
    if (result.requiresConfirmation) {
        const userConfirmed =
            matchesReviewedOverlap?.(result.proposedTask, result.review) ||
            (await askConfirmation(result.reason, undefined, 'indigo'));
        if (userConfirmed && result.context) {
            const confirmResult = await confirmScheduleUnscheduledTask(
                result.context.unscheduledTaskId,
                result.context.scheduledTaskData,
                result.review
            );
            if (confirmResult.success) {
                onTaskScheduled({ task: confirmResult.task });
            } else {
                showAlert(confirmResult.reason || 'Task could not be scheduled.', 'indigo');
                refreshUI();
            }
        } else if (!userConfirmed) {
            showAlert('Task not scheduled to avoid overlap.', 'indigo');
            refreshUI();
        }
    } else if (!result.success) {
        showAlert(result.reason, 'indigo');
        refreshUI();
    } else {
        onTaskScheduled({ task: result.task });
    }
}

export async function handleSaveUnscheduledTaskEdit(taskId) {
    const task = getTaskById(taskId);
    if (!task || task.type !== 'unscheduled' || !task.isEditingInline) {
        logger.error('Task not found or not in inline edit mode for saving:', taskId);
        return;
    }
    const updatedData = getUnscheduledTaskInlineFormData(taskId);
    if (!updatedData) return;
    const result = await updateUnscheduledTask(taskId, updatedData);
    if (result.success) {
        setTaskInlineEditing(taskId, false);
        onTaskEdited({ task: result.task });
        focusEditedUnscheduledTask(taskId);
    } else {
        showAlert(result.reason || 'Could not save unscheduled task.', 'indigo');
        refreshUI();
    }
}

function focusEditedUnscheduledTask(taskId) {
    const list = getUnscheduledTaskListElement();
    const card = Array.from(list?.children ?? []).find((item) => item.dataset.taskId === taskId);
    restoreEditTriggerFocus(card?.querySelector('.btn-unscheduled-task-actions-menu'));
}

export function handleCancelUnscheduledTaskEdit(taskId) {
    const task = getTaskById(taskId);
    if (task && task.type === 'unscheduled' && task.isEditingInline) {
        setTaskInlineEditing(taskId, false);
        refreshUI();
        focusEditedUnscheduledTask(taskId);
    } else {
        logger.warn('Task not found or not in inline edit mode for cancel:', taskId);
    }
}

export async function handleToggleCompleteUnscheduledTask(taskId) {
    logger.debug(`Toggling complete status for unscheduled task: ${taskId}`);
    const result = await toggleUnscheduledTaskCompleteState(taskId);
    if (result && result.success) {
        onTaskEdited({ task: result.task });
    } else {
        showAlert(
            result.reason || 'Could not update task completion status.',
            getThemeForTaskId(taskId)
        );
        refreshUI();
    }
}

/**
 * Create the named business actions consumed by the Unscheduled list UI.
 * @returns {Object} Named Unscheduled task actions
 */
export function createUnscheduledTaskActions() {
    return {
        schedule: handleScheduleUnscheduledTask,
        startTimer: handleStartTimerFromUnscheduledTask,
        edit: handleEditUnscheduledTask,
        delete: handleDeleteUnscheduledTask,
        confirmSchedule: handleConfirmScheduleTask,
        saveEdit: handleSaveUnscheduledTaskEdit,
        cancelEdit: handleCancelUnscheduledTaskEdit,
        toggleComplete: handleToggleCompleteUnscheduledTask
    };
}
