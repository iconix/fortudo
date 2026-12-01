import { logger } from './utils.js';
import {
    initSync,
    debouncedSync,
    triggerSync,
    waitForSyncPreflight,
    waitForIdleSync,
    teardownSync,
    assertPersistenceAllowed,
    isPersistenceAllowed,
    registerExpectedLocalRevision,
    getLastDivergenceAudit,
    reportStoragePreparationError,
    resumeStoragePreparation,
    getSyncStatus,
    reportReplicaReplaced
} from './sync-manager.js';
import { getEditReadiness } from './edit-readiness.js';
import { createSyncFetch } from './sync-transport.js';
import {
    applyWriterContract,
    stripWriterContract,
    validateLocalDocumentContract
} from './document-contract.js';
import { buildLocalRecoveryBundle, downloadLocalRecoveryBundle } from './local-recovery.js';
import {
    createGuidedRecovery,
    getRecoveryRoute,
    recoveryRouteKey,
    RECOVERY_ARCHIVE_DATABASE
} from './guided-recovery.js';

const DOC_TYPES = Object.freeze({
    TASK: 'task',
    ACTIVITY: 'activity',
    CONFIG: 'config'
});

const LEGACY_TASK_TYPES = new Set(['scheduled', 'unscheduled']);
const LEGACY_TASK_ID_PREFIXES = ['sched-', 'unsched-'];

/** @type {Object|null} PouchDB database instance */
let db = null;
let logicalDatabaseName = null;
let activeStorageOptions = {};
let activeRemoteUrl = null;
let removeRecoveryRouteListener = null;
let storageSessionId = 0;
let storagePreparationPromise = null;
let storageHydrationPromise = null;
let resolveStorageHydration = null;
let timerStopReadinessPromise = null;
let resolveTimerStopReadiness = null;
let acceptingEarlyTimerStops = false;
const queuedTimerStops = new Set();
let queuedTimerIntentTail = Promise.resolve();
let storagePreparationPending = false;
let preparationSyncDeferred = false;

/** @type {Map<string, string>} In-memory map of task id -> PouchDB _rev */
const taskRevMap = new Map();
/** @type {Map<string, string>} In-memory map of activity id -> PouchDB _rev */
const activityRevMap = new Map();
/** @type {Map<string, string>} In-memory map of config id -> PouchDB _rev */
const configRevMap = new Map();

function ensureStorageInitialized() {
    if (!db) {
        throw new Error('Storage not initialized. Call initStorage first.');
    }
}

function clearRevStores() {
    taskRevMap.clear();
    activityRevMap.clear();
    configRevMap.clear();
}

async function settleStoragePreparation() {
    if (!storagePreparationPromise) return;
    try {
        await storagePreparationPromise;
    } catch {
        // The preparation failure has already been surfaced; room teardown may proceed.
    }
}

function beginStorageHydrationGate() {
    storagePreparationPending = true;
    acceptingEarlyTimerStops = true;
    if (!storageHydrationPromise) {
        storageHydrationPromise = new Promise((resolve) => {
            resolveStorageHydration = resolve;
        });
    }
    if (!timerStopReadinessPromise) {
        timerStopReadinessPromise = new Promise((resolve) => {
            resolveTimerStopReadiness = resolve;
        });
    }
}

function markTimerStopReady() {
    acceptingEarlyTimerStops = false;
    resolveTimerStopReadiness?.();
    resolveTimerStopReadiness = null;
    timerStopReadinessPromise = null;
}

function clearStorageHydrationGate({ flushDeferredSync = true } = {}) {
    storagePreparationPending = false;
    markTimerStopReady();
    resolveStorageHydration?.();
    resolveStorageHydration = null;
    storageHydrationPromise = null;
    if (preparationSyncDeferred) {
        preparationSyncDeferred = false;
        if (flushDeferredSync) {
            debouncedSync();
        }
    }
}

function requestSyncAfterWrite({ allowDuringPreparation = false } = {}) {
    if (storagePreparationPending && allowDuringPreparation) {
        preparationSyncDeferred = true;
        return;
    }
    debouncedSync();
}

function getRevStore(docType) {
    switch (docType) {
        case DOC_TYPES.TASK:
            return taskRevMap;
        case DOC_TYPES.ACTIVITY:
            return activityRevMap;
        case DOC_TYPES.CONFIG:
            return configRevMap;
        default:
            throw new Error(`Unsupported docType: ${docType}`);
    }
}

function hasDocType(doc) {
    return !!doc && Object.prototype.hasOwnProperty.call(doc, 'docType');
}

function hasLegacyTaskId(id) {
    return LEGACY_TASK_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

function isInternalDoc(doc) {
    return !doc || !doc._id || doc._id.startsWith('_') || doc._deleted;
}

function isLegacyTaskDoc(doc) {
    if (isInternalDoc(doc) || hasDocType(doc)) {
        return false;
    }

    return LEGACY_TASK_TYPES.has(doc.type) || hasLegacyTaskId(doc._id);
}

const isTaskDoc = (doc) => doc?.docType === DOC_TYPES.TASK || isLegacyTaskDoc(doc);
const isActivityDoc = (doc) => doc?.docType === DOC_TYPES.ACTIVITY;
const isConfigDoc = (doc) => doc?.docType === DOC_TYPES.CONFIG;

function getStoredDocType(doc) {
    if (isActivityDoc(doc)) {
        return DOC_TYPES.ACTIVITY;
    }
    if (isConfigDoc(doc)) {
        return DOC_TYPES.CONFIG;
    }
    if (isTaskDoc(doc)) {
        return DOC_TYPES.TASK;
    }
    return null;
}

function normalizeStoredDoc(doc) {
    const normalized = stripWriterContract(doc);
    normalized.id = normalized._id;
    delete normalized._id;
    delete normalized._rev;
    if (
        normalized.category === null &&
        normalized.categoryId === null &&
        normalized.categoryIdentityVersion === null
    ) {
        delete normalized.category;
        delete normalized.categoryId;
        delete normalized.categoryIdentityVersion;
    }
    return normalized;
}

function toStoredDoc(record, docType) {
    const doc = { ...record, _id: record.id, docType };
    delete doc.id;
    return createContractedDocument(doc);
}

function createContractedDocument(document) {
    const contracted = applyWriterContract(document);
    const validation = validateLocalDocumentContract(contracted);
    if (!validation.ok) {
        throw new Error(`Persistence contract rejected the document: ${validation.code}`);
    }
    return contracted;
}

function assertCanPersist({ allowDuringPreparation = false } = {}) {
    try {
        if (
            logicalDatabaseName &&
            db &&
            (getRecoveryRoute(logicalDatabaseName)?.databaseName || logicalDatabaseName) !== db.name
        ) {
            const error = new Error(
                'This room was repaired in another tab. Reload before making changes.'
            );
            error.userMessage = error.message;
            throw error;
        }
        assertPersistenceAllowed?.();
        if (storagePreparationPending && !allowDuringPreparation) {
            throw new Error('Storage preparation pending');
        }
    } catch (error) {
        error.userMessage ||= getEditReadiness(
            getSyncStatus?.(),
            storagePreparationPending
        ).message;
        throw error;
    }
}

function recordExpectedRevision(id, revision) {
    registerExpectedLocalRevision?.(id, revision);
}

async function loadAllRows() {
    ensureStorageInitialized();
    const result = await db.allDocs({ include_docs: true });
    return result.rows;
}

function seedRevisionStore(rows) {
    for (const row of rows) {
        const docType = getStoredDocType(row.doc);
        if (!docType) {
            continue;
        }
        getRevStore(docType).set(row.id, row.value.rev);
    }
}

function hasSameTrackedRevision(revStore, snapshot, id) {
    return revStore.has(id) === snapshot.has(id) && revStore.get(id) === snapshot.get(id);
}

function refreshRevisionStore(docType, rows, snapshot) {
    const revStore = getRevStore(docType);
    const loadedRevisions = new Map(
        rows
            .filter((row) => getStoredDocType(row.doc) === docType)
            .map((row) => [row.id, row.value.rev])
    );
    const candidateIds = new Set([...snapshot.keys(), ...loadedRevisions.keys()]);

    for (const id of candidateIds) {
        if (!hasSameTrackedRevision(revStore, snapshot, id)) {
            continue;
        }
        if (loadedRevisions.has(id)) {
            revStore.set(id, loadedRevisions.get(id));
        } else {
            revStore.delete(id);
        }
    }
}

function refreshOneTrackedRevision(docType, id, revision, snapshot) {
    const revStore = getRevStore(docType);
    if (!hasSameTrackedRevision(revStore, snapshot, id)) {
        return;
    }
    if (revision) {
        revStore.set(id, revision);
    } else {
        revStore.delete(id);
    }
}

async function loadDocsByPredicate(predicate, docType) {
    const revisionSnapshot = new Map(getRevStore(docType));
    const rows = await loadAllRows();
    refreshRevisionStore(docType, rows, revisionSnapshot);
    return rows
        .map((row) => row.doc)
        .filter(predicate)
        .map(normalizeStoredDoc);
}

async function getTrackedRevision(id, docType) {
    const revStore = getRevStore(docType);
    const trackedRevision = revStore.get(id);
    if (trackedRevision) {
        return trackedRevision;
    }

    try {
        const existingDoc = await db.get(id);
        if (getStoredDocType(existingDoc) !== docType) {
            return null;
        }
        revStore.set(id, existingDoc._rev);
        return existingDoc._rev;
    } catch (err) {
        if (err.status === 404) {
            return null;
        }
        throw err;
    }
}

async function putTypedDoc(record, docType, options = {}) {
    ensureStorageInitialized();
    assertCanPersist(options);

    const doc = toStoredDoc(record, docType);
    const existingRev = await getTrackedRevision(record.id, docType);
    if (existingRev) {
        doc._rev = existingRev;
    }

    const result = await db.put(doc);
    getRevStore(docType).set(record.id, result.rev);
    recordExpectedRevision(record.id, result.rev);
    requestSyncAfterWrite(options);
}

async function deleteTypedDoc(id, docType, logLabel, options = {}) {
    ensureStorageInitialized();
    assertCanPersist(options);

    const revStore = getRevStore(docType);
    const rev = await getTrackedRevision(id, docType);
    if (!rev) {
        logger.warn(`${logLabel}: No rev found for id ${id}, document may not exist.`);
        return;
    }

    await deleteRevision(id, rev, revStore, options);
}

async function deleteRevision(id, rev, revStore, options) {
    try {
        const result = await db.put(
            createContractedDocument({ _id: id, _rev: rev, _deleted: true })
        );
        revStore.delete(id);
        recordExpectedRevision(id, result.rev);
    } catch (err) {
        if (err.status !== 404) {
            throw err;
        }
        revStore.delete(id);
    }
    requestSyncAfterWrite(options);
}

export function getLoadedTaskRevision(id) {
    return taskRevMap.get(id) || null;
}

export async function deleteTimerSourceTask(id, expectedRevision, options) {
    ensureStorageInitialized();
    assertCanPersist(options);
    let doc;
    try {
        doc = await db.get(id);
    } catch (error) {
        if (error.status === 404) return true;
        throw error;
    }
    if (getStoredDocType(doc) === DOC_TYPES.TASK && doc.type === 'unscheduled') {
        if (doc._rev !== expectedRevision) return false;
        await deleteRevision(id, expectedRevision, getRevStore(DOC_TYPES.TASK), options);
    }
    return true;
}

async function loadTypedDocById(id, predicate, docType) {
    ensureStorageInitialized();
    const revisionSnapshot = new Map(getRevStore(docType));

    try {
        const doc = await db.get(id);
        if (!predicate(doc)) {
            refreshOneTrackedRevision(docType, id, null, revisionSnapshot);
            return null;
        }
        refreshOneTrackedRevision(docType, id, doc._rev, revisionSnapshot);
        return normalizeStoredDoc(doc);
    } catch (err) {
        if (err.status === 404) {
            refreshOneTrackedRevision(docType, id, null, revisionSnapshot);
            return null;
        }
        throw err;
    }
}

/**
 * Initialize storage with a room code.
 * Creates/opens a PouchDB database scoped to the room.
 * @param {string} roomCode - The room identifier
 * @param {Object} [options] - PouchDB options (e.g., { adapter: 'memory' } for tests)
 * @param {string|null} [remoteUrl] - Remote CouchDB URL for sync (null to disable)
 */
export async function initStorage(roomCode, options = {}, remoteUrl = null, lifecycle = {}) {
    removeRecoveryRouteListener?.();
    if (db) {
        await settleStoragePreparation();
        storagePreparationPromise = null;
        storageSessionId += 1;
        clearStorageHydrationGate({ flushDeferredSync: false });
        if (queuedTimerStops.size > 0) {
            await waitForQueuedTimerStops();
        }
        await waitForIdleSync();
        teardownSync();
        await db.close();
    }

    clearRevStores();
    const PDB = window.PouchDB;
    logicalDatabaseName = `fortudo-${roomCode}`;
    activeStorageOptions = options;
    activeRemoteUrl = remoteUrl;
    const dbName = getRecoveryRoute(logicalDatabaseName)?.databaseName || logicalDatabaseName;
    db = new PDB(dbName, options);
    storageSessionId += 1;

    const rows = await loadAllRows();
    seedRevisionStore(rows);

    initSync(db, remoteUrl);
    const handleRouteChange = (event) => {
        if (event.key !== recoveryRouteKey(logicalDatabaseName)) return;
        // Old tabs retain their original database, but must stop writes and replication.
        reportReplicaReplaced?.();
        document.dispatchEvent(new Event('fortudo-replica-replaced'));
    };
    window.addEventListener('storage', handleRouteChange);
    removeRecoveryRouteListener = () => window.removeEventListener('storage', handleRouteChange);
    if (!lifecycle.deferPreflight) {
        await waitForSyncPreflight?.();
    }
    if (remoteUrl && !lifecycle.deferInitialSync) {
        await triggerSync?.();
    }
    logger.info(`Storage initialized for room: ${roomCode}`);
}

/**
 * Initialize storage and run idempotent storage preparation steps.
 * @param {string} roomCode
 * @param {Object} [options]
 * @param {string|null} [remoteUrl]
 * @param {{deferCompletion?: boolean, deferInitialSync?: boolean}} [lifecycle]
 * @returns {Promise<void|{complete: () => Promise<void>}>}
 */
export async function prepareStorage(roomCode, options = {}, remoteUrl = null, lifecycle = {}) {
    await initStorage(roomCode, options, remoteUrl, {
        deferInitialSync: true,
        deferPreflight: lifecycle.deferCompletion === true
    });

    const preparedDb = db;
    const preparedSessionId = storageSessionId;
    let completionPromise = null;
    let previousAttemptFailed = false;
    beginStorageHydrationGate();

    const assertCurrentPreparation = () => {
        if (db !== preparedDb || storageSessionId !== preparedSessionId) {
            throw new Error('Storage preparation no longer belongs to the active room.');
        }
    };

    const complete = () => {
        if (!completionPromise) {
            completionPromise = (async () => {
                let failed = false;
                try {
                    assertCurrentPreparation();
                    if (previousAttemptFailed) {
                        beginStorageHydrationGate();
                        await resumeStoragePreparation?.();
                    }
                    await waitForSyncPreflight?.();
                    assertCurrentPreparation();
                    if (isPersistenceAllowed?.() !== false) {
                        await migrateDocTypes();
                    }
                    assertCurrentPreparation();
                    if (remoteUrl && !lifecycle.deferInitialSync) {
                        await triggerSync?.();
                    }
                    previousAttemptFailed = false;
                    if (storagePreparationPromise === completionPromise) {
                        storagePreparationPromise = null;
                    }
                } catch (error) {
                    failed = true;
                    previousAttemptFailed = true;
                    if (db === preparedDb && storageSessionId === preparedSessionId) {
                        reportStoragePreparationError?.();
                    }
                    throw error;
                } finally {
                    if (failed) {
                        completionPromise = null;
                    }
                }
            })();
            storagePreparationPromise = completionPromise;
        }
        return completionPromise;
    };

    if (lifecycle.deferCompletion) {
        return {
            complete,
            markStopReady: () => {
                assertCurrentPreparation();
                markTimerStopReady();
            },
            markFailed: () => {
                assertCurrentPreparation();
                previousAttemptFailed = true;
                completionPromise = null;
                beginStorageHydrationGate();
                reportStoragePreparationError?.();
            },
            markHydrated: () => {
                assertCurrentPreparation();
                clearStorageHydrationGate();
            }
        };
    }

    await complete();
    clearStorageHydrationGate();
}

/**
 * Wait until the active room's audited preparation and initial sync have settled.
 * Timer-stop UI uses this to retain a click-time intent without opening other writes early.
 */
export async function waitForStoragePreparation() {
    const waitingSessionId = storageSessionId;
    const preparation = storagePreparationPromise;
    const hydration = storageHydrationPromise;
    if (preparation) {
        await preparation;
    }
    if (hydration) {
        await hydration;
    }
    if (waitingSessionId !== storageSessionId) {
        throw new Error('The active room changed during storage preparation.');
    }
    assertCanPersist();
}

/**
 * Run a user timer-stop intent once the remote timer identity has been hydrated.
 * Intents captured before that point receive the only startup write exception.
 * @param {(options: {allowDuringPreparation: boolean}) => Promise<unknown>} action
 * @returns {Promise<unknown>}
 */
function runTimerIntentWhenReady(action) {
    const waitingSessionId = storageSessionId;
    const preparation = storagePreparationPromise;
    const canWriteEarly = storagePreparationPending && acceptingEarlyTimerStops;
    const readiness = canWriteEarly ? timerStopReadinessPromise : storageHydrationPromise;

    const runIntent = async () => {
        if (preparation) {
            await preparation;
        }
        if (readiness) {
            await readiness;
        }
        if (waitingSessionId !== storageSessionId) {
            throw new Error('The active room changed before the timer could be stopped.');
        }
        assertPersistenceAllowed?.();
        return action({ allowDuringPreparation: canWriteEarly });
    };

    const queuedStop = canWriteEarly
        ? queuedTimerIntentTail.catch(() => {}).then(runIntent)
        : runIntent();

    if (canWriteEarly) {
        queuedTimerIntentTail = queuedStop;
        queuedTimerStops.add(queuedStop);
        queuedStop.finally(() => queuedTimerStops.delete(queuedStop)).catch(() => {});
    }
    return queuedStop;
}

/** Queue a timer-stop intent captured during startup preparation. */
export function runTimerStopWhenReady(action) {
    return runTimerIntentWhenReady(action);
}

/** Queue a stop-current/start-next timer transition captured during startup preparation. */
export function runTimerTransitionWhenReady(action) {
    return runTimerIntentWhenReady(action);
}

/** Wait for timer-stop intents captured before startup hydration. */
export async function waitForQueuedTimerStops() {
    while (queuedTimerStops.size > 0) {
        await Promise.allSettled([...queuedTimerStops]);
    }
}

/** @returns {boolean} Whether ordinary writes and direct sync are still gated. */
export function isStoragePreparationPending() {
    return storagePreparationPending;
}

/**
 * Write a single task to PouchDB.
 * Handles both insert and update (upsert) via _rev tracking.
 * @param {Object} task - Task object (must have `id` field)
 */
export async function putTask(task) {
    await putTypedDoc(task, DOC_TYPES.TASK);
}

/**
 * Error containing the successful and failed rows returned by a task batch write.
 */
export class TaskBatchWriteError extends Error {
    /**
     * @param {Object[]} results - PouchDB bulkDocs row results
     */
    constructor(results) {
        const succeededIds = results.filter((result) => result.ok).map((result) => result.id);
        const failures = results.filter((result) => !result.ok);
        super('One or more task documents could not be persisted.');
        this.name = 'TaskBatchWriteError';
        this.succeededIds = succeededIds;
        this.failures = failures;
    }
}

/**
 * Upsert only the supplied task documents and report each successful row.
 * @param {Object[]} tasksToPut - Task objects to write
 * @returns {Promise<{succeededIds: string[]}>}
 * @throws {TaskBatchWriteError} When one or more PouchDB rows fail
 */
export async function putTasks(tasksToPut) {
    ensureStorageInitialized();
    assertCanPersist();
    if (tasksToPut.length === 0) {
        return { succeededIds: [] };
    }

    const docs = await Promise.all(
        tasksToPut.map(async (task) => {
            const doc = toStoredDoc(task, DOC_TYPES.TASK);
            const revision = await getTrackedRevision(task.id, DOC_TYPES.TASK);
            if (revision) {
                doc._rev = revision;
            }
            return doc;
        })
    );
    const results = await db.bulkDocs(docs);
    const succeededIds = [];

    for (const result of results) {
        if (result.ok) {
            taskRevMap.set(result.id, result.rev);
            succeededIds.push(result.id);
            recordExpectedRevision(result.id, result.rev);
        }
    }

    if (succeededIds.length > 0) {
        debouncedSync();
    }
    if (results.some((result) => !result.ok)) {
        throw new TaskBatchWriteError(results);
    }

    return { succeededIds };
}

/**
 * Write a single activity to PouchDB.
 * Handles insert/update via _rev tracking and enforces docType.
 * @param {Object} activity - Activity object (must have `id`)
 */
export async function putActivity(activity, options = {}) {
    await putTypedDoc(activity, DOC_TYPES.ACTIVITY, options);
}

/**
 * Write or update a config document.
 * Enforces docType isolation and tracks revisions.
 * @param {Object} config - Config object (must have `id`)
 */
export async function putConfig(config, options = {}) {
    await putTypedDoc(config, DOC_TYPES.CONFIG, options);
}

/**
 * Delete a single task from PouchDB by id.
 * @param {string} id - Task id to delete
 */
export async function deleteTask(id) {
    await deleteTypedDoc(id, DOC_TYPES.TASK, 'deleteTask');
}

/**
 * Delete only the supplied task documents and report each successful row.
 * Missing task IDs are treated as already deleted.
 * @param {string[]} taskIds - Task IDs to delete
 * @returns {Promise<{succeededIds: string[]}>}
 * @throws {TaskBatchWriteError} When one or more PouchDB rows fail
 */
export async function deleteTasks(taskIds) {
    ensureStorageInitialized();
    assertCanPersist();
    const uniqueTaskIds = [...new Set(taskIds)];
    if (uniqueTaskIds.length === 0) {
        return { succeededIds: [] };
    }

    const candidates = await Promise.all(
        uniqueTaskIds.map(async (id) => ({
            id,
            revision: await getTrackedRevision(id, DOC_TYPES.TASK)
        }))
    );
    const existing = candidates.filter(({ revision }) => revision);
    const alreadyDeletedIds = candidates.filter(({ revision }) => !revision).map(({ id }) => id);
    if (existing.length === 0) {
        return { succeededIds: alreadyDeletedIds };
    }

    const results = await db.bulkDocs(
        existing.map(({ id, revision }) =>
            createContractedDocument({ _id: id, _rev: revision, _deleted: true })
        )
    );
    const succeededIds = [...alreadyDeletedIds];

    for (const result of results) {
        if (result.ok) {
            taskRevMap.delete(result.id);
            succeededIds.push(result.id);
            recordExpectedRevision(result.id, result.rev);
        }
    }

    if (results.some((result) => result.ok)) {
        debouncedSync();
    }
    if (results.some((result) => !result.ok)) {
        throw new TaskBatchWriteError(results);
    }

    return { succeededIds };
}

/**
 * Delete a single activity by id.
 * @param {string} id - Activity id
 */
export async function deleteActivity(id) {
    await deleteTypedDoc(id, DOC_TYPES.ACTIVITY, 'deleteActivity');
}

/**
 * Delete a single config document by id.
 * @param {string} id - Config document id
 */
export async function deleteConfig(id, options = {}) {
    await deleteTypedDoc(id, DOC_TYPES.CONFIG, 'deleteConfig', options);
}

/**
 * Load all tasks from PouchDB.
 * Maps _id back to id and strips _rev before returning.
 * @returns {Promise<Object[]>} Array of task objects
 */
export async function loadTasks() {
    const tasks = await loadDocsByPredicate(isTaskDoc, DOC_TYPES.TASK);
    // Historical unscheduled tasks may omit priority. Project the display/edit
    // default without rewriting the persisted body or its revision identity.
    return tasks.map((task) =>
        task.type === 'unscheduled' ? { ...task, priority: task.priority ?? 'medium' } : task
    );
}

/**
 * Load all activity documents.
 * @returns {Promise<Object[]>}
 */
export function loadActivityById(id) {
    return loadTypedDocById(id, isActivityDoc, DOC_TYPES.ACTIVITY);
}

export async function loadActivities() {
    return loadDocsByPredicate(isActivityDoc, DOC_TYPES.ACTIVITY);
}

/**
 * Load a single config document by id.
 * Returns null when the document is missing or not marked as config.
 * @param {string} configId - Config document id
 * @returns {Promise<Object|null>}
 */
export async function loadConfig(configId) {
    return loadTypedDocById(configId, isConfigDoc, DOC_TYPES.CONFIG);
}

function normalizeConfigWinner(doc) {
    const normalized = normalizeStoredDoc(doc);
    delete normalized._conflicts;
    return normalized;
}

/**
 * Load a config document together with any losing CouchDB revision leaves.
 * PouchDB metadata remains internal to the persistence layer.
 * @param {string} configId - Config document id
 * @returns {Promise<{config: Object|null, conflictRevisions: string[]}>}
 */
export async function loadConfigWithConflicts(configId) {
    ensureStorageInitialized();
    const revisionSnapshot = new Map(configRevMap);

    try {
        const doc = await db.get(configId, { conflicts: true });
        if (!isConfigDoc(doc)) {
            refreshOneTrackedRevision(DOC_TYPES.CONFIG, configId, null, revisionSnapshot);
            return { config: null, conflictRevisions: [] };
        }

        refreshOneTrackedRevision(DOC_TYPES.CONFIG, configId, doc._rev, revisionSnapshot);
        return {
            config: normalizeConfigWinner(doc),
            conflictRevisions: Array.isArray(doc._conflicts) ? [...doc._conflicts] : []
        };
    } catch (err) {
        if (err.status === 404) {
            refreshOneTrackedRevision(DOC_TYPES.CONFIG, configId, null, revisionSnapshot);
            return { config: null, conflictRevisions: [] };
        }
        throw err;
    }
}

function isConflictResult(result) {
    return result?.name === 'conflict' || result?.status === 409;
}

/**
 * Preserve the latest winning config revision and tombstone all losing leaves.
 * The read/write loop is required because CouchDB bulk writes are not atomic.
 * @param {string} configId - Config document id
 * @param {number} [maxAttempts=5] - Maximum cleanup attempts
 * @returns {Promise<Object|null>} Latest conflict-free config winner
 */
export async function resolveConfigConflicts(configId, maxAttempts = 5, options = {}) {
    ensureStorageInitialized();
    assertCanPersist(options);
    let wroteDocuments = false;

    try {
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
            let winner;
            try {
                winner = await db.get(configId, { conflicts: true });
            } catch (err) {
                if (err.status === 404) {
                    configRevMap.delete(configId);
                    return null;
                }
                throw err;
            }

            if (!isConfigDoc(winner)) {
                configRevMap.delete(configId);
                return null;
            }

            const conflictRevisions = Array.isArray(winner._conflicts) ? winner._conflicts : [];
            if (conflictRevisions.length === 0) {
                configRevMap.set(configId, winner._rev);
                return normalizeConfigWinner(winner);
            }

            const successor = createContractedDocument({ ...winner });
            delete successor._conflicts;
            const documents = [
                successor,
                ...conflictRevisions.map((revision) =>
                    createContractedDocument({
                        _id: configId,
                        _rev: revision,
                        _deleted: true
                    })
                )
            ];
            const results = await db.bulkDocs(documents);
            if (results.some((result) => result.ok)) {
                wroteDocuments = true;
            }

            const nonConflictFailure = results.find(
                (result) => !result.ok && !isConflictResult(result)
            );
            if (nonConflictFailure) {
                const error = new Error('Config conflict cleanup failed.');
                error.failure = nonConflictFailure;
                throw error;
            }

            const winnerResult = results[0];
            if (winnerResult?.ok && configRevMap.get(configId) === winner._rev) {
                configRevMap.set(configId, winnerResult.rev);
            }
            for (const result of results) {
                if (result.ok) {
                    recordExpectedRevision(result.id, result.rev);
                }
            }
        }

        throw new Error('Config conflict cleanup did not converge.');
    } finally {
        if (wroteDocuments) {
            requestSyncAfterWrite(options);
        }
    }
}

/**
 * Get the current PouchDB database instance.
 * @returns {Object|null}
 */
export function getDb() {
    return db;
}

/** Open independent archive and cloud handles scoped to the current room session. */
export async function createStorageRecoverySession({ signal, onProgress = () => {} } = {}) {
    ensureStorageInitialized();
    const source = db;
    const logicalName = logicalDatabaseName;
    const sessionId = storageSessionId;
    const databaseOptions = activeStorageOptions;
    const route = getRecoveryRoute(logicalName);
    const archive = new window.PouchDB(RECOVERY_ARCHIVE_DATABASE, databaseOptions);
    const remote = activeRemoteUrl
        ? new window.PouchDB(activeRemoteUrl, {
              skip_setup: true,
              fetch: createSyncFetch((...args) => window.PouchDB.fetch(...args), {
                  signal,
                  onRetry: (retry) => onProgress({ phase: 'retrying', ...retry }),
                  onRetrySettled: (retry) => onProgress({ phase: 'retry-settled', ...retry })
              })
          })
        : null;
    const assertCurrent = () => {
        if (
            signal?.aborted ||
            db !== source ||
            storageSessionId !== sessionId ||
            (getRecoveryRoute(logicalName)?.databaseName || logicalName) !== source.name
        ) {
            throw new Error('The active room changed. Reopen recovery in the current room.');
        }
    };
    const service = createGuidedRecovery({
        source,
        remote,
        archive,
        logicalName,
        onProgress,
        makeDatabase: (name) => new window.PouchDB(name, databaseOptions),
        assertCurrent,
        assertWritable: () => assertCanPersist(),
        onActivate: () => {
            teardownSync();
            reportStoragePreparationError?.();
        },
        afterWrite: (id, revision) => {
            recordExpectedRevision(id, revision);
            requestSyncAfterWrite();
        }
    });
    return {
        service,
        database: source,
        archiveId: route?.archiveId || null,
        needsRepair: getSyncStatus?.() === 'recovery-required',
        audit: getLastDivergenceAudit?.(),
        list: async () =>
            (await archive.allDocs({ include_docs: true })).rows
                .map((row) => row.doc)
                .filter((saved) => saved.logicalName === logicalName)
                .sort((left, right) =>
                    right.bundle.manifest.createdAt.localeCompare(left.bundle.manifest.createdAt)
                )
                .map((saved) => ({
                    id: saved._id,
                    createdAt: saved.bundle.manifest.createdAt,
                    count: saved.bundle.manifest.leafCount
                })),
        download: async (id) => {
            const saved = await service.load(id);
            downloadLocalRecoveryBundle({
                format: 'fortudo-guided-recovery-v1',
                logicalName,
                bundles: [saved.bundle, ...(saved.supplements || [])],
                decisions: saved.decisions
            });
        },
        close: async () => {
            await archive.close();
            await remote?.close();
        }
    };
}

/**
 * Download the sensitive current-leaf recovery bundle without logging its contents.
 */
export async function exportLocalRecoveryBundle() {
    ensureStorageInitialized();
    const bundle = await buildLocalRecoveryBundle(db, getLastDivergenceAudit?.());
    downloadLocalRecoveryBundle(bundle);
    return {
        leafCount: bundle.manifest.leafCount,
        manifestChecksum: bundle.manifestChecksum
    };
}

/**
 * Destroy the current database. Used for cleanup in tests.
 */
export async function destroyStorage() {
    removeRecoveryRouteListener?.();
    removeRecoveryRouteListener = null;
    if (db) {
        try {
            await settleStoragePreparation();
            storageSessionId += 1;
            clearStorageHydrationGate({ flushDeferredSync: false });
            if (queuedTimerStops.size > 0) {
                await waitForQueuedTimerStops();
            }
            await waitForIdleSync();
            teardownSync();
            await db.destroy();
        } catch (err) {
            logger.warn('destroyStorage: Error destroying database:', err);
        }
        db = null;
        storagePreparationPromise = null;
        clearStorageHydrationGate();
        clearRevStores();
    }
}

/**
 * Adds `docType: 'task'` to legacy task documents that lack the field so that
 * task scoping remains stable for older data.
 */
export async function migrateDocTypes() {
    ensureStorageInitialized();

    const legacyDocs = (await loadAllRows()).map((row) => row.doc).filter(isLegacyTaskDoc);
    if (legacyDocs.length === 0) {
        return;
    }

    assertCanPersist({ allowDuringPreparation: true });
    const docsToUpdate = legacyDocs.map((doc) =>
        createContractedDocument({
            ...doc,
            docType: DOC_TYPES.TASK
        })
    );
    const responses = await db.bulkDocs(docsToUpdate);
    for (const response of responses) {
        if (response.ok) {
            taskRevMap.set(response.id, response.rev);
            recordExpectedRevision(response.id, response.rev);
        }
    }

    if (responses.some((response) => response.ok)) {
        requestSyncAfterWrite({ allowDuringPreparation: true });
    }
}
