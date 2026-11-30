module.exports = {
    prepareStorage: jest.fn(() => Promise.resolve()),
    initStorage: jest.fn(() => Promise.resolve()),
    migrateDocTypes: jest.fn(() => Promise.resolve()),
    putTasks: jest.fn(() => Promise.resolve({ succeededIds: [] })),
    putConfig: jest.fn(() => Promise.resolve()),
    deleteTasks: jest.fn(() => Promise.resolve({ succeededIds: [] })),
    loadTasks: jest.fn(() => []),
    loadActivities: jest.fn(() => []),
    loadConfig: jest.fn(() => Promise.resolve(null)),
    loadConfigWithConflicts: jest.fn(() =>
        Promise.resolve({ config: null, conflictRevisions: [] })
    ),
    resolveConfigConflicts: jest.fn(() => Promise.resolve(null))
};
