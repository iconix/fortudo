import {
    captureFormValues,
    captureTaskDrafts,
    restoreFormValues
} from '../public/js/tasks/form-interaction-state.js';

function editor(option) {
    document.body.innerHTML = `<form data-task-id="t1">
        <input type="hidden" name="task-type" value="scheduled">
        <input type="radio" name="priority" value="low" checked>
        <input type="radio" name="priority" value="high">
        <input type="color" name="color" value="#abcdef" disabled>
        <select name="category"><option>${option}</option></select>
    </form>`;
    return document.querySelector('form');
}

test('a task draft restores an unchecked priority group and clears a vanished category', () => {
    const old = editor('archived');
    old.elements['task-type'].value = 'stale';
    old.elements.priority[0].checked = false;
    const restore = captureTaskDrafts(document, 'form');
    const form = editor('available');
    restore('t1', form);
    expect(form.elements.priority.value).toBe('');
    expect(form.elements.category.selectedIndex).toBe(-1);
    expect(form.elements['task-type'].value).toBe('scheduled');
});

test('settings keep the new select default and remember a disabled custom color', () => {
    const old = editor('archived');
    old.elements.color.value = '#123456';
    const values = captureFormValues(old);
    const form = editor('available');
    restoreFormValues(form, values, { keepMissingSelectDefault: true });
    expect(form.elements.category.value).toBe('available');
    expect(form.elements.color.value).toBe('#123456');
});
