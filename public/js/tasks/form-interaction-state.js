/**
 * Capture the active named form control and its text selection, if any.
 * This state is intentionally DOM-only and must never be persisted with task data.
 * @param {HTMLFormElement} form
 * @returns {{name: string, value: string|null, selectionStart: number|null, selectionEnd: number|null, selectionDirection: string|null}|null}
 */
export function captureFormInteractionState(form) {
    const field = document.activeElement;
    const name = field?.getAttribute?.('name');
    if (!name || !form.contains(field)) return null;

    return {
        name,
        value: 'value' in field ? field.value : null,
        selectionStart: Number.isInteger(field.selectionStart) ? field.selectionStart : null,
        selectionEnd: Number.isInteger(field.selectionEnd) ? field.selectionEnd : null,
        selectionDirection: field.selectionDirection || null
    };
}

/**
 * Restore focus and text selection after a form has been recreated.
 * Matching by name and value handles grouped controls such as radio buttons.
 * @param {HTMLFormElement} form
 * @param {{name: string, value: string|null, selectionStart: number|null, selectionEnd: number|null, selectionDirection: string|null}|null} state
 * @returns {HTMLElement|null}
 */
export function restoreFormInteractionState(form, state) {
    if (!state?.name) return null;

    const field = [...form.querySelectorAll('[name]')].find(
        (candidate) =>
            candidate.getAttribute('name') === state.name &&
            (state.value === null || candidate.value === state.value)
    );
    if (!(field instanceof HTMLElement)) return null;

    field.focus();
    if (
        Number.isInteger(state.selectionStart) &&
        Number.isInteger(state.selectionEnd) &&
        typeof field.setSelectionRange === 'function'
    ) {
        field.setSelectionRange(
            state.selectionStart,
            state.selectionEnd,
            state.selectionDirection || 'none'
        );
    }
    return field;
}

/** Return focus to the item when closing its editor removed the focused control. */
export function restoreEditTriggerFocus(trigger) {
    if (document.activeElement === document.body) {
        trigger?.focus();
    }
}

const DRAFT_FIELDS = 'input[name]:not([type="hidden"]), select[name]';

/** Snapshot editable controls, including disabled custom colors and unchecked radio groups. */
export function captureFormValues(form) {
    const fields = form.querySelectorAll(DRAFT_FIELDS);
    const values = new Map();
    for (const field of fields) {
        if (field.type !== 'radio' || field.checked) values.set(field.name, field.value);
    }
    return values;
}

/** Restore the named controls after their form is rendered again. */
export function restoreFormValues(form, values, { keepMissingSelectDefault = false } = {}) {
    for (const field of form.querySelectorAll(DRAFT_FIELDS)) {
        const value = values.get(field.name);
        if (field.type === 'radio') {
            field.checked = field.value === value;
        } else if (values.has(field.name)) {
            if (
                keepMissingSelectDefault &&
                field.options &&
                !Array.from(field.options).some((option) => option.value === value)
            ) {
                continue;
            }
            field.value = value;
        }
    }
}

/** Snapshot open editors by task before moving or replacing any cards in the list. */
export function captureTaskDrafts(root, selector) {
    const drafts = new Map();
    for (const form of root.querySelectorAll(selector)) {
        const id = form.closest('[data-task-id]').dataset.taskId;
        drafts.set(id, {
            values: captureFormValues(form),
            interaction: captureFormInteractionState(form)
        });
    }
    return (id, form) => {
        const draft = drafts.get(id);
        if (!draft) return;
        restoreFormValues(form, draft.values);
        restoreFormInteractionState(form, draft.interaction);
    };
}
