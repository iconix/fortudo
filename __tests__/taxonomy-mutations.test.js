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
    teardownSync: jest.fn(),
    triggerSync: jest.fn(() => Promise.resolve()),
    onSyncStatusChange: jest.fn()
}));

import {
    initStorage,
    destroyStorage,
    getDb,
    putTask,
    putActivity,
    putConfig
} from '../public/js/storage.js';
import { COLOR_FAMILIES } from '../public/js/category-colors.js';
import { loadTaxonomy } from '../public/js/taxonomy/taxonomy-store.js';
import {
    getTaxonomySnapshot,
    getGroupByKey,
    getCategoryByKey
} from '../public/js/taxonomy/taxonomy-selectors.js';
import {
    addGroup,
    updateGroup,
    deleteGroup,
    archiveGroup,
    restoreGroup,
    archiveAndCreateGroupReplacement,
    addCategory,
    updateCategory,
    deleteCategory,
    archiveCategory,
    restoreCategory,
    archiveAndCreateCategoryReplacement,
    cycleLinkedCategoryColor
} from '../public/js/taxonomy/taxonomy-mutations.js';

let testDbCounter = 0;
function uniqueRoomCode() {
    return `taxonomy-mutations-${testDbCounter++}-${Date.now()}`;
}

async function initAndLoadTaxonomy() {
    await initStorage(uniqueRoomCode(), { adapter: 'memory' });
    await loadTaxonomy();
}

afterEach(async () => {
    await destroyStorage();
});

describe('taxonomy-mutations', () => {
    test('addGroup uses opaque compatibility keys and rejects active label collisions', async () => {
        await initAndLoadTaxonomy();

        const group = await addGroup({ label: 'Deep Focus', colorFamily: 'amber' });

        expect(group).toMatchObject({
            id: expect.stringMatching(/^[0-9a-f-]{36}$/),
            key: expect.stringMatching(/^g-[0-9a-f-]{36}$/),
            label: 'Deep Focus',
            colorFamily: 'amber',
            legacyKeys: [group.key],
            status: 'active',
            archivedAt: null
        });
        expect(group.key).toBe(`g-${group.id}`);
        expect(getGroupByKey(group.key)).toMatchObject({ id: group.id });

        await expect(addGroup({ label: 'deep focus', colorFamily: 'blue' })).rejects.toThrow(
            'already exists'
        );
    });

    test('group mutations validate input, update labels, and allow safe deletion', async () => {
        await initAndLoadTaxonomy();

        await expect(addGroup({ label: '   ' })).rejects.toThrow('Group label is required');
        await expect(updateGroup('missing', { label: 'Nope' })).rejects.toThrow('not found');

        const group = await addGroup({ label: 'Errands', colorFamily: 'rose' });
        await updateGroup(group.key, { label: 'Errands And Life' });

        expect(getGroupByKey(group.key)).toMatchObject({
            id: group.id,
            key: group.key,
            label: 'Errands And Life'
        });

        await deleteGroup(group.key);
        expect(getGroupByKey(group.key)).toBeNull();
    });

    test('updateGroup cascades family changes only to linked children', async () => {
        await initAndLoadTaxonomy();

        await updateCategory('work/deep', { color: '#22c55e' });
        await updateGroup('work', { colorFamily: 'amber' });

        expect(getGroupByKey('work').colorFamily).toBe('amber');
        expect(getCategoryByKey('work/deep').color).toBe('#22c55e');
        expect(COLOR_FAMILIES.amber).toContain(getCategoryByKey('work/meetings').color);
    });

    test('deleteGroup blocks when child categories still belong to it', async () => {
        await initAndLoadTaxonomy();

        await expect(deleteGroup('work')).rejects.toThrow('still has child categories');
    });

    test('deleteGroup blocks when tasks reference the group key', async () => {
        await initAndLoadTaxonomy();
        const category = getGroupByKey('break');
        await putTask({
            id: 'task-break-reference',
            type: 'unscheduled',
            description: 'Break task',
            status: 'incomplete',
            category: category.key,
            categoryId: category.id,
            categoryIdentityVersion: 1
        });

        await expect(deleteGroup('break')).rejects.toThrow('referenced by tasks');
    });

    test('active labels are case-insensitively unique and archived labels are locked', async () => {
        await initAndLoadTaxonomy();

        await expect(addGroup({ label: 'work', colorFamily: 'amber' })).rejects.toThrow(
            'already exists'
        );
        await archiveGroup('work', '2026-07-21T12:00:00.000Z');
        await expect(updateGroup('work', { label: 'Renamed' })).rejects.toThrow(
            'Archived group labels are locked'
        );

        const replacement = await addGroup({ label: 'Work', colorFamily: 'amber' });
        expect(replacement.key).not.toBe('work');
        await expect(restoreGroup('work')).rejects.toThrow('already exists');
    });

    test('archive-and-create group replacement preserves the old identity', async () => {
        await initAndLoadTaxonomy();
        const original = getGroupByKey('personal');

        const replacement = await archiveAndCreateGroupReplacement('personal', {
            label: 'Life',
            colorFamily: 'amber'
        });

        expect(getGroupByKey('personal')).toMatchObject({
            id: original.id,
            label: 'Personal',
            status: 'archived'
        });
        expect(replacement).toMatchObject({
            label: 'Life',
            colorFamily: 'amber',
            status: 'active'
        });
        expect(replacement.id).not.toBe(original.id);
        expect(replacement.key).toBe(`g-${replacement.id}`);
    });

    test('editing a child color back into the family relinks the child', async () => {
        await initAndLoadTaxonomy();

        await updateCategory('work/deep', { color: '#22c55e' });
        await updateCategory('work/deep', { color: COLOR_FAMILIES.blue[0] });

        expect(getCategoryByKey('work/deep').isLinkedToGroupFamily).toBe(true);
    });

    test('updateCategory can deliberately relink a custom child to its group family', async () => {
        await initAndLoadTaxonomy();

        await updateCategory('work/deep', { color: '#22c55e' });
        await updateCategory('work/deep', { linkToGroupFamily: true });

        expect(getCategoryByKey('work/deep').isLinkedToGroupFamily).toBe(true);
        expect(COLOR_FAMILIES.blue).toContain(getCategoryByKey('work/deep').color);
    });

    test('cycleLinkedCategoryColor changes tone while preserving the family link', async () => {
        await initAndLoadTaxonomy();
        await updateCategory('work/meetings', { color: COLOR_FAMILIES.blue[2] });
        const previousColor = getCategoryByKey('work/deep').color;
        const siblingColor = getCategoryByKey('work/meetings').color;
        const parentColor = getGroupByKey('work').color;

        const updated = await cycleLinkedCategoryColor('work/deep');

        expect(updated.color).not.toBe(previousColor);
        expect(updated.color).not.toBe(siblingColor);
        expect(updated.color).not.toBe(parentColor);
        expect(updated.color).toBe(COLOR_FAMILIES.blue[4]);
        expect(COLOR_FAMILIES.blue).toContain(updated.color);
        expect(updated.isLinkedToGroupFamily).toBe(true);
        expect(getCategoryByKey('work/deep')).toMatchObject(updated);
    });

    test('cycleLinkedCategoryColor rejects custom and missing categories', async () => {
        await initAndLoadTaxonomy();
        await updateCategory('work/deep', { color: '#22c55e' });

        await expect(cycleLinkedCategoryColor('work/deep')).rejects.toThrow(
            'Only linked category colors can be regenerated'
        );
        await expect(cycleLinkedCategoryColor('missing/category')).rejects.toThrow('not found');
    });

    test('renaming a group preserves regenerated linked category colors', async () => {
        await initAndLoadTaxonomy();
        const regenerated = await cycleLinkedCategoryColor('work/deep');

        await updateGroup('work', { label: 'Work Updated', colorFamily: 'blue' });

        expect(getCategoryByKey('work/deep').color).toBe(regenerated.color);
        expect(getCategoryByKey('work/deep').isLinkedToGroupFamily).toBe(true);
    });

    test('addCategory validates inputs and can create compatibility groups', async () => {
        await initAndLoadTaxonomy();

        await expect(addCategory({ groupKey: 'work', label: '   ' })).rejects.toThrow(
            'Category label is required'
        );
        await expect(addCategory({ label: 'Errands' })).rejects.toThrow(
            'Category group is required'
        );
        await expect(addCategory({ groupKey: 'missing', label: 'Errands' })).rejects.toThrow(
            'Group "missing" not found'
        );
        await expect(
            addCategory({
                groupKey: 'health',
                label: 'Exercise',
                color: '#10b981',
                allowCreateGroup: true
            })
        ).rejects.toThrow('Group label is required');

        const category = await addCategory({
            groupKey: 'health',
            groupLabel: 'Health',
            label: 'Exercise',
            color: '#10b981',
            allowCreateGroup: true
        });

        const compatibilityGroup = getGroupByKey(category.groupKey);
        expect(compatibilityGroup).toMatchObject({
            key: expect.stringMatching(/^g-[0-9a-f-]{36}$/),
            label: 'Health'
        });
        expect(category).toMatchObject({
            key: expect.stringMatching(/\/c-[0-9a-f-]{36}$/),
            groupKey: compatibilityGroup.key,
            color: '#10b981'
        });
    });

    test('addGroup, addCategory, and deleteCategory keep persisted taxonomy writable', async () => {
        await initAndLoadTaxonomy();

        const group = await addGroup({ label: 'Health', colorFamily: 'green' });
        const category = await addCategory({ groupKey: group.key, label: 'Exercise' });

        expect(getGroupByKey(group.key)).not.toBeNull();
        expect(getCategoryByKey(category.key)).not.toBeNull();

        await deleteCategory(category.key);

        expect(getCategoryByKey(category.key)).toBeNull();
    });

    test('category mutations validate lookup failures and block deleting referenced keys', async () => {
        await initAndLoadTaxonomy();

        await expect(updateCategory('missing', { label: 'Nope' })).rejects.toThrow('not found');
        await expect(deleteCategory('missing')).rejects.toThrow('not found');

        const category = getCategoryByKey('work/deep');
        await putTask({
            id: 'task-category-reference',
            type: 'unscheduled',
            description: 'Deep work task',
            status: 'incomplete',
            category: category.key,
            categoryId: category.id,
            categoryIdentityVersion: 1
        });

        await expect(deleteCategory('work/deep')).rejects.toThrow('referenced by tasks');
    });

    describe('overlapping taxonomy deletes', () => {
        test.each([
            ['personal', 'personal'],
            ['personal', 'break'],
            ['break', 'personal'],
            ['work/deep', 'work/deep'],
            ['work/deep', 'work/meetings'],
            ['work/meetings', 'work/deep'],
            ['personal', 'work/deep'],
            ['work/deep', 'personal'],
            ['work', 'work/deep'],
            ['work/deep', 'work']
        ])(
            '%s then %s preserves exactly the expected records after reload',
            async (first, second) => {
                await initAndLoadTaxonomy();
                await addGroup({ label: 'Neighbor', colorFamily: 'amber' });
                const before = getTaxonomySnapshot();
                const targets = [first, second];
                const deletable = new Set(targets.filter((key) => key !== 'work'));
                const expected = Object.fromEntries(
                    Object.entries(before).map(([kind, records]) => [
                        kind,
                        records.filter((record) => !deletable.has(record.key))
                    ])
                );

                const outcomes = await Promise.allSettled(
                    targets.map((key) =>
                        before.groups.some((group) => group.key === key)
                            ? deleteGroup(key)
                            : deleteCategory(key)
                    )
                );
                const inMemory = getTaxonomySnapshot();
                await loadTaxonomy();
                expect(getTaxonomySnapshot()).toEqual(expected);
                expect(inMemory).toEqual(expected);
                expect(
                    outcomes.map((outcome) =>
                        outcome.status === 'fulfilled' ? 'deleted' : outcome.reason.message
                    )
                ).toEqual(
                    targets.map((key) =>
                        key === 'work' ? 'Group "work" still has child categories' : 'deleted'
                    )
                );
            }
        );
    });

    test.each([true, false])('child creation during a group delete (commit=%s)', async (commit) => {
        await initAndLoadTaxonomy();
        const before = getTaxonomySnapshot();
        const db = getDb();
        const put = db.put.bind(db);
        let entered, release, deletion;
        const writing = new Promise((resolve) => {
            entered = resolve;
        });
        const gate = new Promise((resolve) => {
            release = resolve;
        });
        const blocked = jest
            .spyOn(db, 'put')
            .mockImplementationOnce(async (...args) => {
                entered();
                await gate;
                if (!commit) throw new Error('Interrupted group deletion');
                return put(...args);
            })
            .mockImplementationOnce(async (...args) => {
                await deletion.catch(() => {});
                return put(...args);
            });
        try {
            deletion = deleteGroup('personal');
            await writing;
            const creation = addCategory({ groupKey: 'personal', label: 'Concurrent child' });
            const outcomes = Promise.allSettled([deletion, creation]);
            release();
            const [removed, added] = await outcomes;
            expect(removed.status).toBe(commit ? 'fulfilled' : 'rejected');
            if (commit) {
                expect(added.status).toBe('rejected');
                expect(getTaxonomySnapshot().categories).toEqual(before.categories);
                expect(getGroupByKey('personal')).toBeNull();
            } else {
                expect(getGroupByKey('personal')).toBeTruthy();
                expect(added.status).toBe('fulfilled');
                expect(
                    getTaxonomySnapshot().categories.filter((c) => c.label === 'Concurrent child')
                ).toHaveLength(1);
            }
            await addGroup({ label: 'Unrelated group' });
            const after = getTaxonomySnapshot();
            await loadTaxonomy();
            expect(getTaxonomySnapshot()).toEqual(after);
        } finally {
            release();
            blocked.mockRestore();
        }
    });

    test('a failed category delete preserves its record while the next group delete commits', async () => {
        await initAndLoadTaxonomy();
        const category = getCategoryByKey('work/deep');
        const write = jest
            .spyOn(require('../public/js/storage.js'), 'putConfig')
            .mockRejectedValueOnce(new Error('Write interrupted'));
        try {
            const first = deleteCategory(category.key);
            const second = deleteGroup('personal');
            await expect(first).rejects.toThrow('Write interrupted');
            await second;
            expect(getCategoryByKey(category.key)).toEqual(category);
            await loadTaxonomy();
            expect(getCategoryByKey(category.key)).toEqual(category);
            expect(getGroupByKey('personal')).toBeNull();
        } finally {
            write.mockRestore();
        }
    });

    test('hard deletion checks activities and the running timer by opaque identity', async () => {
        await initAndLoadTaxonomy();
        const category = getCategoryByKey('work/meetings');
        await putActivity({
            id: 'activity-reference',
            description: 'Private activity',
            startDateTime: '2026-07-21T09:00:00.000Z',
            endDateTime: '2026-07-21T09:30:00.000Z',
            duration: 30,
            category: category.key,
            categoryId: category.id,
            categoryIdentityVersion: 1
        });

        await expect(deleteCategory(category.key)).rejects.toThrow('referenced by activities');

        await putConfig({
            id: 'config-running-activity',
            activityId: 'activity-running',
            category: 'work/comms',
            categoryId: getCategoryByKey('work/comms').id,
            categoryIdentityVersion: 1
        });
        await expect(deleteCategory('work/comms')).rejects.toThrow('running timer');
    });

    test('archived categories remain resolvable, lock labels, and can be restored', async () => {
        await initAndLoadTaxonomy();

        await archiveCategory('work/deep', '2026-07-21T12:00:00.000Z');
        expect(getCategoryByKey('work/deep')).toMatchObject({
            status: 'archived',
            archivedAt: '2026-07-21T12:00:00.000Z'
        });
        await expect(updateCategory('work/deep', { label: 'Changed meaning' })).rejects.toThrow(
            'Archived category labels are locked'
        );

        await restoreCategory('work/deep');
        expect(getCategoryByKey('work/deep')).toMatchObject({
            status: 'active',
            archivedAt: null
        });
    });

    test('archive-and-create replacement preserves the old identity and creates a new one', async () => {
        await initAndLoadTaxonomy();
        const original = getCategoryByKey('work/deep');

        const replacement = await archiveAndCreateCategoryReplacement('work/deep', {
            label: 'Strategy',
            color: '#22c55e'
        });

        expect(getCategoryByKey('work/deep')).toMatchObject({
            id: original.id,
            label: original.label,
            status: 'archived'
        });
        expect(replacement).toMatchObject({
            label: 'Strategy',
            groupId: original.groupId,
            status: 'active'
        });
        expect(replacement.id).not.toBe(original.id);
        expect(replacement.key).not.toBe(original.key);
    });
});
