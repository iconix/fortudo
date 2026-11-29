/**
 * @jest-environment jsdom
 */

jest.mock('../public/js/taxonomy/taxonomy-selectors.js', () => ({
    getSelectableCategoryOptions: jest.fn(() => [
        { value: 'work', label: 'Work', indentLevel: 0 },
        { value: 'work/deep', label: 'Deep Work', indentLevel: 1 }
    ]),
    resolveCategoryKey: jest.fn((key) =>
        key === 'work/deep'
            ? { kind: 'category', record: { key, label: 'Deep Work', color: '#0ea5e9' } }
            : null
    ),
    renderCategoryBadge: jest.fn((reference) =>
        reference?.category ? `<span class="category-badge">${reference.category}</span>` : ''
    )
}));

import {
    getScheduledTaskListElement,
    renderGapHTML,
    renderBoundaryMarkerHTML,
    renderTasks,
    refreshCurrentGapHighlight
} from '../public/js/tasks/scheduled-renderer.js';
import {
    timeToDateTime,
    calculateEndDateTime,
    extractDateFromDateTime
} from '../public/js/utils.js';

// Helper to create a scheduled task
function createTask(id, startTime, duration, options = {}) {
    const testDate = options.date || '2025-01-15';
    const startDateTime = timeToDateTime(startTime, testDate);
    const endDateTime = calculateEndDateTime(startDateTime, duration);

    return {
        id,
        type: 'scheduled',
        description: options.description || `Task ${id}`,
        startDateTime,
        endDateTime,
        duration,
        status: options.status || 'incomplete',
        locked: options.locked || false,
        editing: options.editing || false,
        confirmingDelete: false
    };
}

describe('Scheduled Task Renderer Tests', () => {
    beforeEach(() => {
        document.body.innerHTML = '<div id="scheduled-task-list"></div>';
    });

    afterEach(() => {
        jest.useRealTimers();
        document.body.innerHTML = '';
    });

    describe('renderGapHTML', () => {
        test('returns string containing schedule-gap class', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('schedule-gap');
        });

        test('returns string containing role="button" for clickable gap', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('role="button"');
        });

        test('includes data-gap-start and data-gap-end attributes', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('data-gap-start="2025-01-15T11:00:00.000Z"');
            expect(html).toContain('data-gap-end="2025-01-15T11:30:00.000Z"');
        });

        test('includes data-gap-duration attribute', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('data-gap-duration="30"');
        });

        test('includes cursor-pointer class for clickability', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('cursor-pointer');
        });

        test('includes tabindex="0" for keyboard accessibility', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('tabindex="0"');
        });

        test('includes a + icon for visual add affordance', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:30:00.000Z',
                durationMinutes: 30
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('gap-plus-icon');
            expect(html).toContain('>+ </span>');
        });

        test('formats duration correctly for 90 min gap', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T12:30:00.000Z',
                durationMinutes: 90
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('1h 30m free');
        });

        test('formats duration correctly for sub-hour gap', () => {
            const gap = {
                afterTaskId: '1',
                startISO: '2025-01-15T11:00:00.000Z',
                endISO: '2025-01-15T11:15:00.000Z',
                durationMinutes: 15
            };
            const html = renderGapHTML(gap);
            expect(html).toContain('15m free');
        });
    });

    describe('renderTasks with gaps', () => {
        const mockInitListeners = jest.fn();
        const mockCallbacks = { onCompleteTask: jest.fn() };

        test('renders a compact neutral empty state', () => {
            renderTasks([], mockCallbacks, mockInitListeners, null);

            const message = getScheduledTaskListElement().querySelector('p');
            expect(message.textContent).toBe('Nothing scheduled for today.');
            expect(message.className).toBe('px-2 py-2 text-sm text-slate-400 sm:text-slate-500');
        });

        test('two tasks with gap produces a .schedule-gap element between them', () => {
            const tasks = [
                createTask('1', '10:00', 60), // 10:00 - 11:00
                createTask('2', '11:30', 60) // 11:30 - 12:30
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const gapEl = list.querySelector('.schedule-gap');
            expect(gapEl).not.toBeNull();
            expect(gapEl.textContent).toContain('30m free');
        });

        test('two back-to-back tasks produce no .schedule-gap', () => {
            const tasks = [
                createTask('1', '10:00', 60), // 10:00 - 11:00
                createTask('2', '11:00', 60) // 11:00 - 12:00
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const gapEl = list.querySelector('.schedule-gap');
            expect(gapEl).toBeNull();
        });

        test('single task produces no .schedule-gap', () => {
            const tasks = [createTask('1', '10:00', 60)];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const gapEl = list.querySelector('.schedule-gap');
            expect(gapEl).toBeNull();
        });

        test('renders category badge next to the task description when category is set', () => {
            const tasks = [
                {
                    ...createTask('1', '10:00', 60, { description: 'Deep Work Task' }),
                    category: 'work/deep'
                }
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const badge = document.querySelector('.category-badge');
            expect(badge).not.toBeNull();
            expect(badge.textContent).toBe('work/deep');
        });

        test('wraps a long URL inside its own shrinkable description element', () => {
            const longUrl =
                'https://www.geoffreylitt.com/2026/07/02/understanding-is-the-new-bottleneck.html';
            const tasks = [
                createTask('url', '10:00', 60, {
                    description: longUrl
                })
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const description = document.querySelector('.task-description');
            expect(description).not.toBeNull();
            expect(description.textContent).toBe(longUrl);
        });

        test('uses the scheduled teal accent on task rows', () => {
            renderTasks(
                [createTask('accent', '10:00', 30)],
                mockCallbacks,
                mockInitListeners,
                null
            );

            const taskCard = document.querySelector('[data-task-id="accent"]');
            expect(taskCard.className).toContain('border-l-4');
            expect(taskCard.className).toContain('border-l-teal-400');
        });

        test('renders do-now for active and future incomplete scheduled tasks', () => {
            jest.useFakeTimers();
            jest.setSystemTime(new Date('2025-01-15T10:15:00.000'));
            const tasks = [
                createTask('active', '10:00', 60, { description: 'Active Task' }),
                createTask('future', '11:30', 30, { description: 'Future Task' }),
                createTask('completed', '12:30', 30, {
                    description: 'Completed Task',
                    status: 'completed'
                })
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const activeTask = document.querySelector('[data-task-id="active"]');
            const futureTask = document.querySelector('[data-task-id="future"]');
            const completedTask = document.querySelector('[data-task-id="completed"]');

            expect(activeTask.querySelector('.btn-task-actions-menu')).not.toBeNull();
            expect(activeTask.querySelector('.btn-do-now')).not.toBeNull();
            expect(futureTask.querySelector('.task-actions-menu')).not.toBeNull();
            expect(futureTask.querySelector('.task-actions-menu').hasAttribute('hidden')).toBe(
                true
            );
            expect(futureTask.querySelector('.btn-do-now')).not.toBeNull();
            expect(futureTask.querySelector('.btn-do-now').textContent).toContain('Do now');
            expect(futureTask.querySelector('.btn-do-now .fa-bolt')).not.toBeNull();
            expect(completedTask.querySelector('.btn-do-now')).toBeNull();
            jest.useRealTimers();
        });

        test('renders do-now for a late incomplete scheduled task', () => {
            jest.useFakeTimers();
            jest.setSystemTime(new Date('2025-01-15T10:15:00.000'));
            const lateTask = createTask('late', '09:00', 30, {
                description: 'Late Task'
            });

            renderTasks([lateTask], mockCallbacks, mockInitListeners, null);

            expect(document.querySelector('[data-task-id="late"] .btn-do-now')).not.toBeNull();
            jest.useRealTimers();
        });

        test('renders lock action copy based on lock state', () => {
            jest.useFakeTimers();
            jest.setSystemTime(new Date('2025-01-15T10:15:00.000'));
            const unlockedTask = createTask('unlocked', '11:30', 30, {
                description: 'Unlocked Task'
            });
            const lockedTask = createTask('locked', '12:30', 30, {
                description: 'Locked Task',
                locked: true
            });

            renderTasks([unlockedTask, lockedTask], mockCallbacks, mockInitListeners, null);

            const unlockedTaskElement = document.querySelector('[data-task-id="unlocked"]');
            const lockedTaskElement = document.querySelector('[data-task-id="locked"]');

            expect(unlockedTaskElement.querySelector('.btn-lock').textContent).toContain(
                'Lock time'
            );
            expect(lockedTaskElement.querySelector('.btn-lock').textContent).toContain(
                'Allow reschedule'
            );
            jest.useRealTimers();
        });

        test('shows a passive icon-only fixed-time indicator on locked scheduled tasks', () => {
            const unlockedTask = createTask('unlocked', '11:30', 30, {
                description: 'Unlocked Task'
            });
            const lockedTask = createTask('locked', '12:30', 30, {
                description: 'Locked Task',
                locked: true
            });

            renderTasks([unlockedTask, lockedTask], mockCallbacks, mockInitListeners, null);

            const unlockedTaskElement = document.querySelector('[data-task-id="unlocked"]');
            const lockedTaskElement = document.querySelector('[data-task-id="locked"]');
            const badge = lockedTaskElement.querySelector('.scheduled-lock-badge');

            expect(unlockedTaskElement.querySelector('.scheduled-lock-badge')).toBeNull();
            expect(badge).not.toBeNull();
            expect(badge.textContent.trim()).toBe('');
            expect(badge.getAttribute('aria-label')).toBe(
                'Time is locked to prevent auto-rescheduling.'
            );
            expect(badge.getAttribute('title')).toBe(
                'Time is locked to prevent auto-rescheduling.'
            );
            expect(badge.querySelector('.fa-lock')).not.toBeNull();
        });

        test('keeps the actions menu open when delete is waiting for confirmation', () => {
            jest.useFakeTimers();
            jest.setSystemTime(new Date('2025-01-15T10:15:00.000'));
            const tasks = [
                {
                    ...createTask('confirm-delete', '10:30', 30),
                    confirmingDelete: true
                }
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const task = document.querySelector('[data-task-id="confirm-delete"]');
            expect(task.className).toContain('z-40');
            expect(task.querySelector('.btn-task-actions-menu').getAttribute('aria-expanded')).toBe(
                'true'
            );
            expect(task.querySelector('.task-actions').className).toContain('z-50');
            expect(task.querySelector('.task-actions-menu').hasAttribute('hidden')).toBe(false);
            expect(task.querySelector('.btn-delete').textContent).toContain('Confirm delete');
            jest.useRealTimers();
        });

        test('gap elements do not have data-task-id attribute', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const gapEls = list.querySelectorAll('.schedule-gap');
            gapEls.forEach((el) => {
                expect(el.hasAttribute('data-task-id')).toBe(false);
            });
        });
    });

    describe('refreshCurrentGapHighlight', () => {
        const mockInitListeners = jest.fn();
        const mockCallbacks = { onCompleteTask: jest.fn() };

        test('gap matching current time gets teal highlight classes', () => {
            const tasks = [
                createTask('1', '10:00', 60), // 10:00 - 11:00
                createTask('2', '11:30', 60) // 11:30 - 12:30
            ];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            // Time within the gap (11:00 - 11:30)
            const gapEl = document.querySelector('.schedule-gap');
            const withinGap = new Date(gapEl.dataset.gapStart);
            withinGap.setMinutes(withinGap.getMinutes() + 15);

            refreshCurrentGapHighlight(withinGap);

            expect(gapEl.classList.contains('text-teal-400')).toBe(true);
            expect(gapEl.classList.contains('text-slate-500')).toBe(false);
            const borderSpans = gapEl.querySelectorAll('.border-t');
            borderSpans.forEach((s) => {
                expect(s.classList.contains('border-teal-400')).toBe(true);
                expect(s.classList.contains('border-solid')).toBe(true);
            });
        });

        test('current gap label counts down from now', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            refreshCurrentGapHighlight(new Date('2025-01-15T11:10:00.000'));

            const gapEl = document.querySelector('.schedule-gap');
            expect(gapEl.textContent).toContain('20m until next');
            expect(gapEl.getAttribute('title')).toContain('20m available until next task');
        });

        test('gap label returns to total duration when it is no longer current', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            refreshCurrentGapHighlight(new Date('2025-01-15T11:10:00.000'));
            refreshCurrentGapHighlight(new Date('2025-01-15T12:00:00.000'));

            const gapEl = document.querySelector('.schedule-gap');
            expect(gapEl.textContent).toContain('30m free');
        });

        test('gap NOT matching current time keeps default slate classes', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            // Time outside the gap
            const outsideGap = new Date('2025-01-15T09:00:00.000Z');

            refreshCurrentGapHighlight(outsideGap);

            const gapEl = document.querySelector('.schedule-gap');
            expect(gapEl.classList.contains('text-slate-500')).toBe(true);
            expect(gapEl.classList.contains('text-teal-400')).toBe(false);
            const borderSpans = gapEl.querySelectorAll('.border-t');
            borderSpans.forEach((s) => {
                expect(s.classList.contains('border-slate-600')).toBe(true);
                expect(s.classList.contains('border-dashed')).toBe(true);
            });
        });

        test('no errors when no gap elements exist', () => {
            const tasks = [createTask('1', '10:00', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            expect(() => {
                refreshCurrentGapHighlight(new Date());
            }).not.toThrow();
        });

        test('"before" boundary shown when now < first task start', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            // Use local time (no Z) to match timeToDateTime output
            const beforeFirstTask = new Date('2025-01-15T08:00:00.000');
            refreshCurrentGapHighlight(beforeFirstTask);

            const beforeBoundary = document.querySelector(
                '.schedule-boundary[data-boundary="before"]'
            );
            expect(beforeBoundary.classList.contains('hidden')).toBe(false);

            const afterBoundary = document.querySelector(
                '.schedule-boundary[data-boundary="after"]'
            );
            expect(afterBoundary.classList.contains('hidden')).toBe(true);
            expect(beforeBoundary.textContent).toContain('now');
            expect(beforeBoundary.textContent).toContain('next in 2h');
        });

        test('keeps the all-done marker hidden while an enclosing task is running', () => {
            const tasks = [createTask('long', '10:00', 60), createTask('short', '10:10', 10)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);
            refreshCurrentGapHighlight(new Date('2025-01-15T10:30:00'));
            expect(
                document.querySelector('[data-boundary="after"]').classList.contains('hidden')
            ).toBe(true);
        });

        test('"after" boundary shown when now >= last task end', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            // Use local time (no Z) to match timeToDateTime output
            const afterLastTask = new Date('2025-01-15T13:00:00.000');
            refreshCurrentGapHighlight(afterLastTask);

            const afterBoundary = document.querySelector(
                '.schedule-boundary[data-boundary="after"]'
            );
            expect(afterBoundary.classList.contains('hidden')).toBe(false);
            expect(afterBoundary.textContent).toContain('now');
            expect(afterBoundary.textContent).toContain('all done');

            const beforeBoundary = document.querySelector(
                '.schedule-boundary[data-boundary="before"]'
            );
            expect(beforeBoundary.classList.contains('hidden')).toBe(true);
        });

        test('both boundaries hidden when now is between tasks', () => {
            const tasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            // Use local time (no Z) to match timeToDateTime output
            const betweenTasks = new Date('2025-01-15T11:15:00.000');
            refreshCurrentGapHighlight(betweenTasks);

            const boundaries = document.querySelectorAll('.schedule-boundary');
            boundaries.forEach((el) => {
                expect(el.classList.contains('hidden')).toBe(true);
            });
        });
    });

    describe('renderBoundaryMarkerHTML', () => {
        test('contains schedule-boundary class', () => {
            const html = renderBoundaryMarkerHTML('2025-01-15T10:00:00.000Z', 'before');
            expect(html).toContain('schedule-boundary');
        });

        test('contains hidden class (starts hidden)', () => {
            const html = renderBoundaryMarkerHTML('2025-01-15T10:00:00.000Z', 'before');
            expect(html).toContain('hidden');
        });

        test('includes data-boundary and data-boundary-time attributes', () => {
            const html = renderBoundaryMarkerHTML('2025-01-15T10:00:00.000Z', 'after');
            expect(html).toContain('data-boundary="after"');
            expect(html).toContain('data-boundary-time="2025-01-15T10:00:00.000Z"');
        });

        test('contains "now" text', () => {
            const html = renderBoundaryMarkerHTML('2025-01-15T10:00:00.000Z', 'before');
            expect(html).toContain('now');
        });
    });

    describe('renderTasks with boundary markers', () => {
        const mockInitListeners = jest.fn();
        const mockCallbacks = { onCompleteTask: jest.fn() };

        test('output contains boundary with data-boundary="before"', () => {
            const tasks = [createTask('1', '10:00', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const beforeBoundary = list.querySelector('.schedule-boundary[data-boundary="before"]');
            expect(beforeBoundary).not.toBeNull();
        });

        test('output contains boundary with data-boundary="after"', () => {
            const tasks = [createTask('1', '10:00', 60)];
            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const afterBoundary = list.querySelector('.schedule-boundary[data-boundary="after"]');
            expect(afterBoundary).not.toBeNull();
        });

        test('reuses existing boundary elements across task rerenders', () => {
            const initialTasks = [createTask('1', '10:00', 60), createTask('2', '11:30', 60)];
            renderTasks(initialTasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const initialBeforeBoundary = list.querySelector(
                '.schedule-boundary[data-boundary="before"]'
            );
            const initialAfterBoundary = list.querySelector(
                '.schedule-boundary[data-boundary="after"]'
            );

            const updatedTasks = [createTask('1', '10:15', 60), createTask('2', '11:45', 60)];
            renderTasks(updatedTasks, mockCallbacks, mockInitListeners, mockCallbacks);

            const updatedBeforeBoundary = list.querySelector(
                '.schedule-boundary[data-boundary="before"]'
            );
            const updatedAfterBoundary = list.querySelector(
                '.schedule-boundary[data-boundary="after"]'
            );

            expect(updatedBeforeBoundary).toBe(initialBeforeBoundary);
            expect(updatedAfterBoundary).toBe(initialAfterBoundary);
            expect(updatedBeforeBoundary.dataset.boundaryTime).toBe(updatedTasks[0].startDateTime);
            expect(updatedAfterBoundary.dataset.boundaryTime).toBe(updatedTasks[1].endDateTime);
        });
    });

    describe('renderTasks with editing task overlap pre-population', () => {
        const mockInitListeners = jest.fn();
        const mockCallbacks = { onCompleteTask: jest.fn() };
        const today = extractDateFromDateTime(new Date());

        test('shows overlap warning when editing task overlaps another', () => {
            const tasks = [
                createTask('1', '10:00', 60, { date: today }),
                createTask('2', '10:30', 60, { editing: true, date: today })
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const warningEl = list.querySelector('.edit-overlap-warning');
            expect(warningEl).not.toBeNull();
            expect(warningEl.textContent).toContain('overlaps');
        });

        test('changes save button to amber when editing task overlaps', () => {
            const tasks = [
                createTask('1', '10:00', 60, { date: today }),
                createTask('2', '10:30', 60, { editing: true, date: today })
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const saveBtn = list.querySelector('.btn-save-edit');
            expect(saveBtn).not.toBeNull();
            expect(saveBtn.className).toContain('bg-amber-500/30');
            expect(saveBtn.className).toContain('border-amber-400/60');
            expect(saveBtn.className).not.toContain('bg-gradient-to-r');
            expect(saveBtn.textContent).toContain('Reschedule');
        });

        test('no overlap warning when editing task does not overlap', () => {
            const tasks = [
                createTask('1', '10:00', 60, { date: today }),
                createTask('2', '12:00', 60, { editing: true, date: today })
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const warningEl = list.querySelector('.edit-overlap-warning');
            expect(warningEl).not.toBeNull();
            expect(warningEl.textContent).toBe('');
        });

        test('pre-populates end time hint for editing task', () => {
            const tasks = [createTask('1', '10:00', 90, { editing: true, date: today })];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const list = getScheduledTaskListElement();
            const hintEl = list.querySelector('.edit-end-time-hint');
            expect(hintEl).not.toBeNull();
            expect(hintEl.textContent).toContain('AM');
        });

        test('renders category select for editing task with current category selected', () => {
            const tasks = [
                {
                    ...createTask('1', '10:00', 90, { editing: true, date: today }),
                    category: 'work/deep'
                }
            ];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const select = document.querySelector('form[id^="edit-task-"] select[name="category"]');
            const dot = document.querySelector('.scheduled-edit-category-dot');
            expect(select).not.toBeNull();
            expect(select.value).toBe('work/deep');
            expect(select.querySelector('option[value="work/deep"]').textContent).toBe(
                '› Deep Work'
            );
            expect(dot).not.toBeNull();
            expect(dot.style.backgroundColor).toBe('rgb(14, 165, 233)');
        });

        test('updates scheduled edit category color dot when category changes', () => {
            const tasks = [createTask('1', '10:00', 90, { editing: true, date: today })];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const select = document.querySelector('form[id^="edit-task-"] select[name="category"]');
            const dot = document.querySelector('.scheduled-edit-category-dot');
            select.value = 'work/deep';
            select.dispatchEvent(new Event('change', { bubbles: true }));

            expect(dot.style.backgroundColor).toBe('rgb(14, 165, 233)');
        });

        test('preserves scheduled edit form drafts across incidental re-renders', () => {
            const tasks = [createTask('1', '10:00', 30, { editing: true, date: today })];

            renderTasks(tasks, mockCallbacks, mockInitListeners, null);

            const form = document.querySelector('form[id^="edit-task-"]');
            form.querySelector('input[name="description"]').value = 'Edited draft';
            form.querySelector('input[name="start-time"]').value = '11:15';
            form.querySelector('input[name="duration-hours"]').value = '1';
            form.querySelector('input[name="duration-minutes"]').value = '45';
            form.querySelector('select[name="category"]').value = 'work/deep';

            renderTasks(tasks, mockCallbacks, mockInitListeners, mockCallbacks);

            const rerenderedForm = document.querySelector('form[id^="edit-task-"]');
            expect(rerenderedForm.querySelector('input[name="description"]').value).toBe(
                'Edited draft'
            );
            expect(rerenderedForm.querySelector('input[name="start-time"]').value).toBe('11:15');
            expect(rerenderedForm.querySelector('input[name="duration-hours"]').value).toBe('1');
            expect(rerenderedForm.querySelector('input[name="duration-minutes"]').value).toBe('45');
            expect(rerenderedForm.querySelector('select[name="category"]').value).toBe('work/deep');
        });
    });
});
