import {
    calculateHoursAndMinutes,
    parseDuration,
    logger,
    convertTo12HourTime,
    extractTimeFromDateTime
} from './utils.js';
import { getTaskState } from './tasks/manager.js';
import { getReviewedOverlap, setupEndTimeHint, setupOverlapWarning } from './tasks/form-utils.js';

// --- Modal Elements ---
const customAlertModal = document.getElementById('custom-alert-modal');
const customAlertTitle = document.getElementById('custom-alert-title');
const customAlertMessage = document.getElementById('custom-alert-message');
const closeCustomAlertButton = document.getElementById('close-custom-alert-modal');
const okCustomAlertButton = document.getElementById('ok-custom-alert-modal');

const customConfirmModal = document.getElementById('custom-confirm-modal');
const customConfirmTitle = document.getElementById('custom-confirm-title');
const customConfirmMessage = document.getElementById('custom-confirm-message');

const scheduleModal = document.getElementById('schedule-modal');
const scheduleModalTaskName = document.getElementById('schedule-modal-task-name');
const scheduleModalDuration = document.getElementById('schedule-modal-duration');
const closeScheduleModalButton = document.getElementById('close-schedule-modal');
const cancelScheduleModalButton = document.getElementById('cancel-schedule-modal');
const scheduleModalForm = document.getElementById('schedule-modal-form');
const modalStartTimeInput = scheduleModalForm
    ? scheduleModalForm.querySelector('input[name="modal-start-time"]')
    : null;
const modalDurationHoursInput = scheduleModalForm
    ? scheduleModalForm.querySelector('input[name="modal-duration-hours"]')
    : null;
const modalDurationMinutesInput = scheduleModalForm
    ? scheduleModalForm.querySelector('input[name="modal-duration-minutes"]')
    : null;

let cleanupCustomAlertEscape = null;
let resolveCustomAlert = null;
let currentUnscheduledActions = null;
let scheduleModalListenersInitialized = false;

// --- Helper Functions ---
function setModalTheme(title, button, theme = 'violet') {
    const titleClasses = {
        violet: 'text-violet-400',
        slate: 'text-slate-300',
        teal: 'text-teal-400',
        indigo: 'text-indigo-400',
        sky: 'text-sky-400',
        amber: 'text-amber-400',
        rose: 'text-rose-400'
    };
    const buttonClasses = {
        violet: 'bg-violet-500/30 border border-violet-400/60 text-violet-200 hover:bg-violet-500/40',
        slate: 'bg-slate-500/30 border border-slate-400/60 text-slate-200 hover:bg-slate-500/40',
        teal: 'bg-teal-500/30 border border-teal-400/60 text-teal-200 hover:bg-teal-500/40',
        indigo: 'bg-indigo-500/30 border border-indigo-400/60 text-indigo-200 hover:bg-indigo-500/40',
        sky: 'bg-sky-500/30 border border-sky-400/60 text-sky-200 hover:bg-sky-500/40',
        amber: 'bg-amber-500/30 border border-amber-400/60 text-amber-200 hover:bg-amber-500/40',
        rose: 'bg-rose-500/30 border border-rose-400/60 text-rose-200 hover:bg-rose-500/40'
    };
    title.className = `text-xl font-normal ${titleClasses[theme] || titleClasses.violet}`;
    button.className = `${buttonClasses[theme] || buttonClasses.violet} px-5 py-2 rounded-lg font-normal transition-colors disabled:cursor-not-allowed disabled:opacity-50`;
}

function showMessage(modal, titleNode, messageNode, button, title, message, theme, layout) {
    modal.classList.toggle(`${modal.id}--wide`, layout === 'wide');
    titleNode.textContent = title;
    if (message instanceof Node) messageNode.replaceChildren(message);
    else messageNode.textContent = message;
    setModalTheme(titleNode, button, theme);
    modal.classList.remove('hidden');
}

// --- Custom Alert Modal ---
export function hideCustomAlert() {
    cleanupCustomAlertEscape?.();
    cleanupCustomAlertEscape = null;
    if (customAlertModal) customAlertModal.classList.add('hidden');
    resolveCustomAlert?.();
    resolveCustomAlert = null;
}

export function showCustomAlert(
    title,
    message,
    theme = 'violet',
    actionLabel = 'OK',
    layout = 'default'
) {
    if (customAlertTitle && customAlertMessage && customAlertModal && okCustomAlertButton) {
        hideCustomAlert();
        okCustomAlertButton.textContent = actionLabel;
        showMessage(
            customAlertModal,
            customAlertTitle,
            customAlertMessage,
            okCustomAlertButton,
            title,
            message,
            theme,
            layout
        );
        const handleEscape = (event) => {
            if (event.key === 'Escape') {
                hideCustomAlert();
            }
        };
        document.addEventListener('keydown', handleEscape);
        cleanupCustomAlertEscape = () => {
            document.removeEventListener('keydown', handleEscape);
        };
        return new Promise((resolve) => {
            resolveCustomAlert = resolve;
        });
    } else {
        logger.error('Custom alert modal elements not found. Falling back to window.alert.');
        window.alert(`${title}: ${message}`);
        return Promise.resolve();
    }
}

// Initialize alert modal button listeners
if (closeCustomAlertButton) closeCustomAlertButton.addEventListener('click', hideCustomAlert);
if (okCustomAlertButton) okCustomAlertButton.addEventListener('click', hideCustomAlert);

// --- Custom Confirm Modal ---
export function hideCustomConfirm() {
    if (customConfirmModal) customConfirmModal.classList.add('hidden');
}

export function showCustomConfirm(
    title,
    message,
    buttonLabels = { ok: 'OK', cancel: 'Cancel' },
    theme = 'violet',
    layout = 'default'
) {
    const okBtnElement = document.getElementById('ok-custom-confirm-modal');
    const cancelBtnElement = document.getElementById('cancel-custom-confirm-modal');
    const closeBtnElement = document.getElementById('close-custom-confirm-modal');

    if (
        customConfirmTitle &&
        customConfirmMessage &&
        customConfirmModal &&
        okBtnElement instanceof HTMLElement &&
        cancelBtnElement instanceof HTMLElement &&
        closeBtnElement instanceof HTMLElement
    ) {
        return new Promise((resolve) => {
            const [ok, cancel, close] = [okBtnElement, cancelBtnElement, closeBtnElement].map(
                (button) => {
                    const fresh = button.cloneNode(true);
                    button.replaceWith(fresh);
                    return fresh;
                }
            );
            ok.textContent = buttonLabels.ok;
            if (ok instanceof HTMLButtonElement) ok.disabled = false;
            cancel.textContent = buttonLabels.cancel;
            showMessage(
                customConfirmModal,
                customConfirmTitle,
                customConfirmMessage,
                ok,
                title,
                message,
                theme,
                layout
            );
            let settled = false;
            const selectionInputs = [
                ...customConfirmMessage.querySelectorAll('[data-confirm-selection]')
            ];
            const updateSelectionAction = () => {
                if (!(ok instanceof HTMLButtonElement) || selectionInputs.length === 0) {
                    return;
                }
                const selectedCount = selectionInputs.filter(
                    (selection) => selection instanceof HTMLInputElement && selection.checked
                ).length;
                ok.textContent = `${buttonLabels.ok} (${selectedCount})`;
                ok.disabled = selectedCount === 0;
            };
            const settle = (value) => {
                if (settled) {
                    return;
                }
                settled = true;
                document.removeEventListener('keydown', handleEscape);
                customConfirmMessage.removeEventListener('change', updateSelectionAction);
                hideCustomConfirm();
                resolve(value);
            };
            const handleEscape = (event) => {
                if (event.key === 'Escape') {
                    settle(false);
                }
            };
            document.addEventListener('keydown', handleEscape);
            customConfirmMessage.addEventListener('change', updateSelectionAction);
            updateSelectionAction();

            ok.onclick = () => settle(true);
            cancel.onclick = close.onclick = () => settle(false);
        });
    } else {
        logger.error('Custom confirm modal elements not found or not HTMLElements.');
        const fallbackMessage =
            typeof Node !== 'undefined' && message instanceof Node ? message.textContent : message;
        return Promise.resolve(window.confirm(`${title}: ${fallbackMessage}`));
    }
}

// --- Schedule Modal ---
export function hideScheduleModal() {
    if (scheduleModal) scheduleModal.classList.add('hidden');
}

export function showScheduleModal(taskName, taskEstDurationText, taskId, suggestedStartTime) {
    if (!(scheduleModalForm instanceof HTMLFormElement) || !scheduleModal) return;

    scheduleModalTaskName.textContent = taskName;
    scheduleModalDuration.textContent = taskEstDurationText;
    scheduleModalForm.dataset.taskId = taskId;

    const task = getTaskState().find((t) => t.id === taskId);
    if (
        task?.estDuration &&
        modalDurationHoursInput instanceof HTMLInputElement &&
        modalDurationMinutesInput instanceof HTMLInputElement
    ) {
        const { hours, minutes } = calculateHoursAndMinutes(task.estDuration, true);
        modalDurationHoursInput.value = hours.toString();
        modalDurationMinutesInput.value = minutes.toString().padStart(2, '0');
    }

    if (modalStartTimeInput instanceof HTMLInputElement) {
        modalStartTimeInput.value = suggestedStartTime;
        modalStartTimeInput.focus();
        // Trigger hint update with pre-filled values
        modalStartTimeInput.dispatchEvent(new Event('input'));
    }
    scheduleModal.classList.remove('hidden');
}

// Initialize schedule modal button listeners
if (closeScheduleModalButton) closeScheduleModalButton.addEventListener('click', hideScheduleModal);
if (cancelScheduleModalButton)
    cancelScheduleModalButton.addEventListener('click', hideScheduleModal);

function handleScheduleModalSubmit(event) {
    event.preventDefault();
    const taskId = scheduleModalForm.dataset.taskId;
    const startTime =
        modalStartTimeInput instanceof HTMLInputElement ? modalStartTimeInput.value : '';

    let duration = null;
    if (
        modalDurationHoursInput instanceof HTMLInputElement &&
        modalDurationMinutesInput instanceof HTMLInputElement
    ) {
        const durationResult = parseDuration(
            modalDurationHoursInput.value,
            modalDurationMinutesInput.value
        );
        if (!durationResult.valid) {
            showAlert(durationResult.error, 'teal');
            return;
        }
        duration = durationResult.duration;
    }

    if (taskId && startTime && duration !== null) {
        const modalWarningEl = document.getElementById('modal-overlap-warning');
        const matchesReviewedOverlap = getReviewedOverlap(modalWarningEl);
        currentUnscheduledActions.confirmSchedule(
            taskId,
            startTime,
            duration,
            matchesReviewedOverlap
        );
    }
    hideScheduleModal();
}

export function initializeModalEventListeners(unscheduledActions) {
    currentUnscheduledActions = unscheduledActions;
    if (!(scheduleModalForm instanceof HTMLFormElement)) return;
    if (scheduleModalListenersInitialized) return;

    // Wire up end time hint for the schedule modal
    const modalHintElement = document.getElementById('modal-end-time-hint');
    if (
        modalStartTimeInput instanceof HTMLInputElement &&
        modalDurationHoursInput instanceof HTMLInputElement &&
        modalDurationMinutesInput instanceof HTMLInputElement &&
        modalHintElement
    ) {
        setupEndTimeHint(
            modalStartTimeInput,
            modalDurationHoursInput,
            modalDurationMinutesInput,
            modalHintElement
        );
    }

    // Wire up overlap warning for the schedule modal
    const modalOverlapWarning = document.getElementById('modal-overlap-warning');
    const modalScheduleBtn = document.getElementById('schedule-modal-submit-btn');
    if (
        modalStartTimeInput instanceof HTMLInputElement &&
        modalDurationHoursInput instanceof HTMLInputElement &&
        modalDurationMinutesInput instanceof HTMLInputElement &&
        modalOverlapWarning &&
        modalScheduleBtn
    ) {
        setupOverlapWarning(
            modalStartTimeInput,
            modalDurationHoursInput,
            modalDurationMinutesInput,
            modalOverlapWarning,
            modalScheduleBtn,
            () => getTaskState().filter((t) => t.type === 'scheduled'),
            {
                defaultButtonHTML: '<i class="fa-regular fa-calendar-check mr-2"></i>Schedule',
                defaultButtonClasses: modalScheduleBtn.className,
                overlapButtonHTML:
                    '<i class="fa-solid fa-triangle-exclamation mr-2"></i>Reschedule',
                overlapButtonClasses: modalScheduleBtn.className
                    .replace(/bg-teal-500\/30/g, 'bg-amber-500/30')
                    .replace(/border-teal-400\/60/g, 'border-amber-400/60')
                    .replace(/text-teal-200/g, 'text-amber-200')
                    .replace(/hover:bg-teal-500\/40/g, 'hover:bg-amber-500/40')
            }
        );
    }

    scheduleModalForm.addEventListener('submit', handleScheduleModalSubmit);
    scheduleModalListenersInitialized = true;
}

// --- Gap Task Picker Modal ---
const gapTaskPickerModal = document.getElementById('gap-task-picker-modal');
const gapPickerTimeRange = document.getElementById('gap-picker-time-range');
const gapPickerDuration = document.getElementById('gap-picker-duration');
const gapTaskPickerList = document.getElementById('gap-task-picker-list');
const closeGapTaskPickerButton = document.getElementById('close-gap-task-picker-modal');
const cancelGapTaskPickerButton = document.getElementById('cancel-gap-task-picker-modal');

export function hideGapTaskPicker() {
    if (gapTaskPickerModal) gapTaskPickerModal.classList.add('hidden');
}

/**
 * Show the gap task picker modal with a list of unscheduled tasks
 * @param {string} gapStartISO - Gap start time in ISO format
 * @param {string} gapEndISO - Gap end time in ISO format
 * @param {number} durationMinutes - Gap duration in minutes
 * @param {Array} unscheduledTasks - Incomplete unscheduled tasks to display
 * @param {Function} onTaskSelected - Callback when a task is selected: (taskId, gapStartTime) => void
 */
export function showGapTaskPicker(
    gapStartISO,
    gapEndISO,
    durationMinutes,
    unscheduledTasks,
    onTaskSelected
) {
    if (!gapTaskPickerModal || !gapTaskPickerList) {
        logger.error('Gap task picker modal elements not found.');
        return;
    }

    const startTime = extractTimeFromDateTime(new Date(gapStartISO));
    const endTime = extractTimeFromDateTime(new Date(gapEndISO));

    if (gapPickerTimeRange) {
        gapPickerTimeRange.textContent = `${convertTo12HourTime(startTime)} \u2013 ${convertTo12HourTime(endTime)}`;
    }
    if (gapPickerDuration) {
        gapPickerDuration.textContent = calculateHoursAndMinutes(durationMinutes);
    }

    if (unscheduledTasks.length === 0) {
        gapTaskPickerList.innerHTML =
            '<p class="text-slate-400 sm:text-slate-500 text-sm italic px-2">No unscheduled tasks available.</p>';
    } else {
        const options = unscheduledTasks.map((task) => {
            const option = document.createElement('div');
            option.className =
                'gap-task-option flex items-center justify-between p-3 rounded-lg border border-slate-600 hover:border-teal-400 hover:bg-slate-700/50 cursor-pointer transition-all';
            option.dataset.taskId = task.id;
            option.innerHTML = `<div class="min-w-0 flex-1 mr-2">
                <div class="text-slate-200 font-medium text-sm truncate"></div>
                <div class="text-slate-400 text-xs"></div>
            </div><div class="shrink-0"></div>`;
            option.querySelector('.truncate').textContent = task.description;
            const estimate = option.querySelector('.text-xs');
            const duration = task.estDuration
                ? calculateHoursAndMinutes(task.estDuration)
                : 'No estimate';
            estimate.append(`Est: ${duration} `);
            const priority = task.priority || 'medium';
            const label = document.createElement('span');
            const colors = {
                high: 'text-rose-400',
                medium: 'text-amber-400',
                low: 'text-emerald-400'
            };
            label.className = Object.hasOwn(colors, priority) ? colors[priority] : 'text-slate-400';
            label.textContent = `\u2022 ${priority.charAt(0).toUpperCase()}${priority.slice(1)}`;
            estimate.append(label);
            if (task.estDuration) {
                const fits = task.estDuration <= durationMinutes;
                const badge = document.createElement('span');
                badge.className = `${fits ? 'text-emerald-400' : 'text-amber-300'} text-xs whitespace-nowrap`;
                badge.textContent = fits ? 'Fits' : 'Too long';
                option.querySelector('.shrink-0').append(badge);
            }
            option.onclick = () => {
                if (option.dataset.taskId && onTaskSelected) {
                    hideGapTaskPicker();
                    onTaskSelected(option.dataset.taskId, startTime);
                }
            };
            return option;
        });
        gapTaskPickerList.replaceChildren(...options);
    }

    gapTaskPickerModal.classList.remove('hidden');
}

// Initialize gap task picker modal button listeners
if (closeGapTaskPickerButton) closeGapTaskPickerButton.addEventListener('click', hideGapTaskPicker);
if (cancelGapTaskPickerButton)
    cancelGapTaskPickerButton.addEventListener('click', hideGapTaskPicker);

// --- Convenience Wrappers ---
export function showAlert(message, theme = 'violet') {
    return showCustomAlert('Alert', message, theme);
}

/**
 * Show a confirmation dialog with customizable button labels
 * @param {string} message - The message to display
 * @param {{ok: string, cancel: string}=} buttonLabels - Optional custom labels for the buttons
 * @param {string=} theme - The semantic theme for the confirmation action
 * @param {string=} layout - The modal width/layout treatment
 * @param {string=} title - The contextual modal title
 * @returns {Promise<boolean>} - Resolves to true if confirmed, false if cancelled
 */
export function askConfirmation(
    message,
    buttonLabels,
    theme = 'violet',
    layout = 'default',
    title = 'Confirmation'
) {
    return showCustomConfirm(title, message, buttonLabels, theme, layout);
}
