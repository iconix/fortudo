import { overlapsOnDay, renderSavedOverlaps } from '../public/js/tasks/saved-schedule-overlaps.js';

const task = (id, start, end, extra = {}) => ({
    id,
    type: 'scheduled',
    startDateTime: start,
    endDateTime: end,
    ...extra
});
const overnight = task('overnight', '2026-03-07T23:30', '2026-03-08T03:30', { locked: true });
const nextDay = new Date('2026-03-08T12:00');

test('assigns a pair only to days with positive overlap, independent of locks', () => {
    const morning = task('morning', '2026-03-08T00:00', '2026-03-08T00:30', {
        status: 'completed'
    });
    expect(overlapsOnDay([morning, overnight], new Date('2026-03-07T12:00'))).toEqual([]);
    expect(overlapsOnDay([morning, overnight], nextDay)).toEqual([
        { first: overnight, second: morning, historical: false }
    ]);
    const crossing = { ...morning, startDateTime: '2026-03-07T23:55' };
    for (const day of [new Date('2026-03-07T12:00'), nextDay]) {
        expect(overlapsOnDay([crossing, overnight], day)).toHaveLength(1);
    }
});

test('completed pairs are historical and an interval ending at midnight excludes the next day', () => {
    const first = { ...overnight, status: 'completed' };
    const second = task('second', '2026-03-07T23:45', '2026-03-08T00:00', { status: 'completed' });
    const tasks = [
        first,
        second,
        { ...overnight, type: 'unscheduled' },
        task('empty', '2026-03-07T23:50', '2026-03-07T23:50')
    ];
    expect(overlapsOnDay(tasks, new Date('2026-03-07T12:00'))).toEqual([
        { first, second, historical: true }
    ]);
    expect(overlapsOnDay(tasks, nextDay)).toEqual([]);
});

test('the day notice clears when a local change resolves the last historical pair', () => {
    const list = document.createElement('ul');
    const first = { ...overnight, description: 'First', status: 'completed' };
    const second = { ...first, id: 'second', description: 'Second' };
    renderSavedOverlaps(list, [first, second], nextDay);
    expect(list.textContent).toBe('First overlaps Second (both completed)');
    expect(list.hidden).toBe(false);
    renderSavedOverlaps(list, [first], nextDay);
    expect(list.hidden).toBe(true);
    expect(list.childElementCount).toBe(0);
});
