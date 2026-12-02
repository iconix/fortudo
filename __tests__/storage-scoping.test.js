/**
 * @jest-environment jsdom
 */

const { setImmediate } = require('timers');
global.setImmediate = global.setImmediate || setImmediate;

const PouchDB = require('pouchdb');
PouchDB.plugin(require('pouchdb-adapter-memory'));

window.PouchDB = PouchDB;

jest.mock('../public/js/sync-manager.js', () => ({
    initSync: jest.fn(),
    debouncedSync: jest.fn(),
    waitForIdleSync: jest.fn(() => Promise.resolve()),
    teardownSync: jest.fn()
}));

import {
    initStorage,
    loadTasks,
    putTask,
    putTasks,
    deleteTasks,
    getDb,
    destroyStorage
} from '../public/js/storage.js';

let testDbCounter = 0;
function uniqueRoomCode() {
    return `test-room-${testDbCounter++}-${Date.now()}`;
}

afterEach(async () => {
    await destroyStorage();
});

const insertMixedDocs = async () => {
    const db = getDb();
    await db.bulkDocs([
        {
            _id: 'task-doc',
            docType: 'task',
            type: 'scheduled',
            description: 'Doc type task'
        },
        {
            _id: 'legacy-task',
            type: 'unscheduled',
            description: 'Legacy task without docType'
        },
        {
            _id: 'legacy-config',
            categories: [],
            description: 'Legacy non-task doc without docType'
        },
        {
            _id: 'activity-doc',
            docType: 'activity',
            description: 'Activity doc'
        },
        {
            _id: 'config-doc',
            docType: 'config',
            description: 'Config doc'
        },
        {
            _id: 'falsy-doc',
            docType: '',
            description: 'Doc with falsy docType'
        }
    ]);
};

describe('Storage scoping', () => {
    test('putTask adds docType "task" when caller omits it', async () => {
        await initStorage(uniqueRoomCode(), { adapter: 'memory' });
        await putTask({
            id: 'doc-without-doctype',
            type: 'scheduled',
            description: 'Task without docType'
        });
        const doc = await getDb().get('doc-without-doctype');
        expect(doc).toHaveProperty('docType', 'task');
    });

    test('putTask keeps docType "task" when already set', async () => {
        await initStorage(uniqueRoomCode(), { adapter: 'memory' });
        await putTask({
            id: 'doc-with-doctype',
            type: 'unscheduled',
            description: 'Task with docType',
            docType: 'task'
        });
        const doc = await getDb().get('doc-with-doctype');
        expect(doc).toHaveProperty('docType', 'task');
    });

    test('loadTasks only returns task docs and task-shaped legacy docs', async () => {
        await initStorage(uniqueRoomCode(), { adapter: 'memory' });
        await insertMixedDocs();
        const tasks = await loadTasks();
        expect(tasks).toHaveLength(2);
        const ids = tasks.map((t) => t.id).sort();
        expect(ids).toEqual(['legacy-task', 'task-doc']);
        expect(tasks.some((t) => t.id === 'falsy-doc')).toBe(false);
        expect(tasks.some((t) => t.id === 'legacy-config')).toBe(false);
    });

    test('task deltas only change task docs and preserve other docTypes', async () => {
        await initStorage(uniqueRoomCode(), { adapter: 'memory' });
        await insertMixedDocs();

        await deleteTasks(['task-doc', 'legacy-task']);
        await putTasks([
            {
                id: 'replacement',
                type: 'scheduled',
                description: 'Replacement task',
                status: 'incomplete'
            }
        ]);

        const tasks = await loadTasks();
        expect(tasks).toHaveLength(1);
        expect(tasks[0].id).toBe('replacement');

        const db = getDb();
        await expect(db.get('activity-doc')).resolves.toHaveProperty('docType', 'activity');
        await expect(db.get('config-doc')).resolves.toHaveProperty('docType', 'config');
        await expect(db.get('falsy-doc')).resolves.toHaveProperty('docType', '');
        await expect(db.get('legacy-config')).resolves.toEqual(
            expect.objectContaining({
                _id: 'legacy-config',
                categories: []
            })
        );

        await expect(db.get('task-doc')).rejects.toHaveProperty('status', 404);
        await expect(db.get('legacy-task')).rejects.toHaveProperty('status', 404);
    });

    test('putTasks stamps docType "task" on inserted task docs', async () => {
        await initStorage(uniqueRoomCode(), { adapter: 'memory' });
        await putTasks([
            {
                id: 'bulk-without-doctype',
                type: 'scheduled',
                description: 'Bulk task missing docType'
            },
            {
                id: 'bulk-with-doctype',
                type: 'unscheduled',
                description: 'Bulk task already docType',
                docType: 'task'
            }
        ]);

        const db = getDb();
        await expect(db.get('bulk-without-doctype')).resolves.toHaveProperty('docType', 'task');
        await expect(db.get('bulk-with-doctype')).resolves.toHaveProperty('docType', 'task');
    });
});

test('task writes and deletes preserve foreign winners across batch order and cache state', async () => {
    for (const foreignType of ['activity', 'config']) {
        for (const warm of [false, true]) {
            for (const foreignFirst of [false, true]) {
                await initStorage(uniqueRoomCode(), { adapter: 'memory' });
                const db = getDb();
                await db.put({ _id: 'foreign', docType: foreignType, description: 'Keep me' });
                const original = await db.get('foreign');
                if (warm) await loadTasks();
                const records = ['task', 'foreign'].map((id) => ({
                    id,
                    type: 'unscheduled',
                    description: id
                }));
                if (foreignFirst) records.reverse();
                await expect(putTasks(records)).rejects.toThrow();
                expect(await db.get('foreign')).toEqual(original);
                await deleteTasks(records.map((row) => row.id));
                expect(await db.get('foreign')).toEqual(original);
                await expect(db.get('task')).rejects.toMatchObject({ status: 404 });
                await destroyStorage();
            }
        }
    }
});
