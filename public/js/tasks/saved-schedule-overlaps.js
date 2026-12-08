/** Find saved task pairs occupying the same time on the given local calendar day. */
function intervalsOnDay(tasks, day) {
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
    return intervals;
}

function* pairsFrom(intervals, cursor) {
    for (let row = cursor.row; row < intervals.length; row++) {
        const first = intervals[row];
        const start = row === cursor.row ? cursor.column : row + 1;
        for (
            let column = start;
            column < intervals.length && intervals[column].start < first.end;
            column++
        ) {
            const second = intervals[column].task;
            yield {
                first: first.task,
                second,
                historical: first.task.status === 'completed' && second.status === 'completed',
                row,
                column
            };
        }
    }
}

/** Show a page of overlapping tasks, keeping only the current page and its bookmarks. */
export function renderSavedOverlaps(container, tasks, day) {
    const intervals = intervalsOnDay(tasks, day);
    const pages = [{ row: 0, column: 1 }];
    const list = document.createElement('ul');
    list.setAttribute('aria-label', 'Overlapping tasks');
    const previous = document.createElement('button');
    const next = document.createElement('button');
    previous.type = next.type = 'button';
    previous.textContent = 'Previous overlaps';
    next.textContent = 'Next overlaps';
    container.replaceChildren();
    let page = 0;

    function showPage() {
        const pairs = pairsFrom(intervals, pages[page]);
        list.replaceChildren();
        for (let i = 0; i < 25; i++) {
            const pair = pairs.next().value;
            if (!pair) break;
            const item = document.createElement('li');
            const suffix = pair.historical ? ' (both completed)' : '';
            item.textContent = `${pair.first.description} overlaps ${pair.second.description}${suffix}`;
            list.append(item);
        }
        const following = pairs.next().value;
        if (following) pages[page + 1] = { row: following.row, column: following.column };
        previous.disabled = page === 0;
        next.disabled = !following;
        container.hidden = !list.childElementCount;
    }

    showPage();
    if (container.hidden) return;
    container.append(list);
    if (next.disabled) return;
    const navigation = document.createElement('div');
    navigation.className = 'flex gap-2';
    previous.className = next.className = 'underline disabled:opacity-50';
    navigation.append(previous, next);
    container.append(navigation);
    previous.onclick = () => {
        page--;
        showPage();
    };
    next.onclick = () => {
        page++;
        showPage();
    };
}
