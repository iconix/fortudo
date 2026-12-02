import {
    getGroupById,
    getGroupByKey,
    resolveCategoryKey,
    resolveCategoryReference
} from '../taxonomy/taxonomy-selectors.js';

export function resolveActivityCategory(activity) {
    if (typeof resolveCategoryReference === 'function') {
        return resolveCategoryReference(activity);
    }
    return activity.category ? resolveCategoryKey(activity.category) : null;
}

/** Resolve the displayed category or its parent for an insights block or trend. */
export function getInsightCategory(item, { parent = false } = {}) {
    const resolved = resolveActivityCategory(item);

    if (!resolved) {
        return {
            key: 'uncategorized',
            label: 'Uncategorized',
            color: '#64748b'
        };
    }

    let record = resolved.record;
    if (parent && record && resolved.kind !== 'group') {
        record =
            (typeof getGroupById === 'function' && getGroupById(record.groupId)) ||
            getGroupByKey(record.groupKey);
    }
    if (!record) {
        const missingKey =
            resolved.record?.id ||
            resolved.record?.key ||
            item.categoryId ||
            item.category ||
            'missing';
        return {
            key: `unknown-category:${missingKey}`,
            label: 'Unknown category',
            color: '#64748b',
            isIntegrityIssue: true
        };
    }
    const metadata = { key: record.id || record.key, label: record.label, color: record.color };
    if (!parent) metadata.isIntegrityIssue = Boolean(resolved.integrityIssue);
    return metadata;
}
