import { calculateReschedulePlan, findScheduleGaps } from '../public/js/reschedule-engine.js';

const minute = 60_000;
const origin = Date.UTC(2026, 0, 1, 23, 58);
const instant = (offset) => new Date(origin + offset * minute).toISOString();

function task(id, start, end, locked = false) {
    return {
        id,
        type: 'scheduled',
        status: 'incomplete',
        locked,
        startDateTime: instant(start),
        endDateTime: instant(end),
        duration: end - start
    };
}

const intervals = [];
for (let start = 0; start < 5; start++) {
    for (let end = start + 1; end <= 5; end++) intervals.push([start, end]);
}

test('gap markers cover exactly the unoccupied minutes between scheduled tasks', () => {
    for (const a of intervals) {
        for (const b of intervals) {
            for (const c of intervals) {
                const schedule = [a, b, c];
                const tasks = schedule.map(([start, end], i) => task(String(i), start, end));
                const expected = [];
                for (let t = Math.min(a[0], b[0], c[0]); t < Math.max(a[1], b[1], c[1]); t++) {
                    if (!schedule.some(([start, end]) => start <= t && t < end)) expected.push(t);
                }
                const actual = [];
                for (const gap of findScheduleGaps(tasks)) {
                    const start = (Date.parse(gap.startISO) - origin) / minute;
                    const end = (Date.parse(gap.endISO) - origin) / minute;
                    for (let t = start; t < end; t++) actual.push(t);
                }
                expect({ schedule, freeMinutes: actual }).toEqual({
                    schedule,
                    freeMinutes: expected
                });
            }
        }
    }
});

test('a shifted task retains its duration and fits after the trigger without overlapping a lock', () => {
    for (const trigger of intervals) {
        for (const movable of intervals) {
            for (const lock of intervals) {
                if (movable[0] < trigger[0] || movable[0] >= trigger[1] || lock[0] < trigger[1])
                    continue;
                const duration = movable[1] - movable[0];
                let firstFree = trigger[1];
                while (firstFree < lock[1] && firstFree + duration > lock[0]) firstFree++;
                const plan = calculateReschedulePlan(task('trigger', ...trigger), [
                    task('movable', ...movable),
                    task('lock', ...lock, true)
                ]);
                const moves = plan.shiftedTaskPlan.map(({ task, newStart, newEnd }) => [
                    task.id,
                    newStart,
                    newEnd
                ]);
                expect({ trigger, movable, lock, moves }).toEqual({
                    trigger,
                    movable,
                    lock,
                    moves: [['movable', instant(firstFree), instant(firstFree + duration)]]
                });
            }
        }
    }
});
