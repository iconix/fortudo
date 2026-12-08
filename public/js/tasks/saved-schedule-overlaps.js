/** Find saved task pairs occupying the same time on the given local calendar day. */
export function overlapsOnDay(tasks, day) {
    const midnight = new Date(day);
    midnight.setHours(0, 0, 0, 0);
    const tomorrow = new Date(midnight);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const intervals = [];
    for (const task of tasks) {
        if (task.type !== 'scheduled') continue;
        const start = Date.parse(task.startDateTime);
        const end = Date.parse(task.endDateTime);
        if (start < end && start < tomorrow && midnight < end) {
            intervals.push({ task, start, end });
        }
    }
    intervals.sort((a, b) => a.start - b.start || a.task.id.localeCompare(b.task.id));
    const pairs = [];
    for (const [index, first] of intervals.entries()) {
        for (let i = index + 1; i < intervals.length && intervals[i].start < first.end; i++) {
            const second = intervals[i].task;
            pairs.push({
                first: first.task,
                second,
                historical: first.task.status === 'completed' && second.status === 'completed'
            });
        }
    }
    return pairs;
}

/** Show today's saved overlaps whenever the schedule is redrawn. */
export function renderSavedOverlaps(container, tasks, day) {
    const pairs = overlapsOnDay(tasks, day);
    container.hidden = pairs.length === 0;
    container.replaceChildren(
        ...pairs.map(({ first, second, historical }) => {
            const item = document.createElement('li');
            item.textContent = `${first.description} overlaps ${
                second.description
            }${historical ? ' (both completed)' : ''}`;
            return item;
        })
    );
}
