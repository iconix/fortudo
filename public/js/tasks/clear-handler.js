import {
    getTaskState,
    getTodaysScheduledTasks,
    deleteAllTasks,
    deleteAllScheduledTasks,
    deleteCompletedTasks
} from './manager.js';
import { showAlert, askConfirmation } from '../modal-manager.js';
import { showToast } from '../toast-manager.js';
import {
    getClearScheduleButtonElement,
    getClearOptionsDropdownTriggerButtonElement,
    getClearTasksDropdownMenuElement,
    getClearAllOptionElement,
    getClearCompletedOptionElement,
    refreshUI,
    toggleClearTasksDropdown,
    closeClearTasksDropdown
} from '../dom-renderer.js';
import {
    onScheduledTasksCleared,
    onCompletedTasksCleared,
    onAllTasksCleared
} from '../app-coordinator.js';

/**
 * Initialize all clear/delete task button event listeners
 */
export function initializeClearTasksHandlers() {
    function bindClear(button, action) {
        button?.addEventListener('click', async (event) => {
            if (action.menu) event.preventDefault();
            else event.stopPropagation();
            if (!action.hasTasks()) {
                showToast(action.empty, { theme: action.theme });
            } else if (
                await askConfirmation(action.question, undefined, action.confirmTheme || 'rose')
            ) {
                const result = await action.remove();
                if (result.success) {
                    showToast(result.message || action.success, { theme: 'rose' });
                    action.notify();
                } else {
                    showAlert(result.reason || action.failure, 'rose');
                    refreshUI();
                }
            }
            if (action.menu) closeClearTasksDropdown();
        });
    }

    bindClear(getClearScheduleButtonElement(), {
        hasTasks: () => getTodaysScheduledTasks().length > 0,
        remove: () => deleteAllScheduledTasks(),
        notify: () => onScheduledTasksCleared(),
        theme: 'teal',
        empty: 'There are no scheduled tasks to clear.',
        question:
            "Are you sure you want to clear all tasks from Today's Schedule? Unscheduled tasks will not be affected.",
        success: 'All scheduled tasks have been cleared.',
        failure: 'Failed to clear scheduled tasks.'
    });
    bindClear(getClearAllOptionElement(), {
        hasTasks: () => getTaskState().length > 0,
        menu: true,
        remove: () => deleteAllTasks(),
        notify: () => onAllTasksCleared(),
        theme: 'rose',
        empty: 'There are no tasks to delete.',
        question:
            'Are you sure you want to delete ALL tasks (scheduled and unscheduled)? This action cannot be undone.',
        success: 'All tasks have been deleted.',
        failure: 'Failed to delete all tasks.'
    });
    bindClear(getClearCompletedOptionElement(), {
        hasTasks: () => getTaskState().some((task) => task.status === 'completed'),
        menu: true,
        remove: () => deleteCompletedTasks(),
        notify: () => onCompletedTasksCleared(),
        theme: 'slate',
        confirmTheme: 'slate',
        empty: 'There are no completed tasks to clear.',
        question:
            'Are you sure you want to clear all completed tasks? This will remove them from both scheduled and unscheduled lists.',
        success: 'All completed tasks have been cleared.',
        failure: 'Failed to clear completed tasks.'
    });
    getClearOptionsDropdownTriggerButtonElement()?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleClearTasksDropdown();
    });
    window.addEventListener('click', ({ target }) => {
        const controls = [
            getClearOptionsDropdownTriggerButtonElement(),
            getClearTasksDropdownMenuElement(),
            getClearScheduleButtonElement()
        ];
        if (
            controls.every(Boolean) &&
            !(target instanceof Node && controls.some((element) => element.contains(target)))
        ) {
            closeClearTasksDropdown();
        }
    });
}
