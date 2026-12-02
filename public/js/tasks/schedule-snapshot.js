export function scheduleSnapshot(tasks) {
    return JSON.stringify(
        tasks
            .filter((task) => task.type === 'scheduled')
            .map((task) => [
                task.id,
                task.description,
                task.startDateTime,
                task.endDateTime,
                task.duration,
                task.status,
                Boolean(task.locked),
                Boolean(task.editing)
            ])
    );
}
