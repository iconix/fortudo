import {
    resolveCategoryKey,
    resolveCategoryReference,
    getGroupById,
    getGroupByKey,
    getCategoryById,
    getCategoryByKey
} from '../taxonomy/taxonomy-selectors.js';
import { getItemDurationMilliseconds, roundDurationMilliseconds } from './duration.js';

function resolveActivityCategory(activity) {
    if (typeof resolveCategoryReference === 'function') {
        return resolveCategoryReference(activity);
    }
    return activity.category ? resolveCategoryKey(activity.category) : null;
}

function getGroupByIdentity(idOrKey) {
    return (
        (typeof getGroupById === 'function' ? getGroupById(idOrKey) : null) ||
        getGroupByKey(idOrKey)
    );
}

function buildGroupMetadata(group) {
    return {
        key: group.id || group.key,
        compatibilityKey: group.key,
        label: group.label,
        color: group.color,
        isUncategorized: false,
        isIntegrityIssue: false
    };
}

function buildUnknownMetadata(activity) {
    return {
        key: `unknown-category:${activity.categoryId || activity.category || 'missing'}`,
        compatibilityKey: null,
        label: 'Unknown category',
        color: '#64748b',
        isUncategorized: false,
        isIntegrityIssue: true
    };
}

function getParentSummaryMetadata(activity) {
    if (!activity.category && !activity.categoryId) {
        return {
            key: 'uncategorized',
            compatibilityKey: null,
            label: 'Uncategorized',
            color: '#64748b',
            isUncategorized: true,
            isIntegrityIssue: false
        };
    }

    const resolvedCategory = resolveActivityCategory(activity);
    if (!resolvedCategory?.record) {
        return buildUnknownMetadata(activity);
    }

    if (resolvedCategory.kind === 'group') {
        return buildGroupMetadata(resolvedCategory.record);
    }

    const parentGroup = getGroupByIdentity(
        resolvedCategory.record.groupId || resolvedCategory.record.groupKey
    );
    return parentGroup ? buildGroupMetadata(parentGroup) : buildUnknownMetadata(activity);
}

/** Accumulate exact elapsed time and keep the first label and color for each category. */
export function addCategoryDuration(totals, metadata, milliseconds) {
    const entry = totals.get(metadata.key) || { ...metadata, durationMilliseconds: 0 };
    entry.durationMilliseconds += milliseconds;
    totals.set(metadata.key, entry);
    return entry;
}

function summaryItems(entries) {
    return entries
        .map(({ durationMilliseconds, ...item }) => ({
            ...item,
            duration: roundDurationMilliseconds(durationMilliseconds)
        }))
        .sort(
            (a, b) =>
                b.duration - a.duration ||
                a.label.localeCompare(b.label) ||
                a.key.localeCompare(b.key)
        );
}

export function summarizeActivitiesByParentGroup(activities) {
    const totals = new Map();
    for (const activity of activities) {
        const entry = addCategoryDuration(
            totals,
            getParentSummaryMetadata(activity),
            getItemDurationMilliseconds(activity)
        );
        entry.count = (entry.count || 0) + 1;
    }
    return summaryItems([...totals.values()]);
}

export function summarizeExpandedChildCategories(activities, expandedParentGroupId) {
    if (!expandedParentGroupId || expandedParentGroupId === 'uncategorized') {
        return null;
    }

    const parentGroup = getGroupByIdentity(expandedParentGroupId);
    if (!parentGroup) {
        return null;
    }
    const parentIdentity = parentGroup.id || parentGroup.key;

    const summaryMap = new Map();

    for (const activity of activities) {
        if (!activity.category && !activity.categoryId) {
            continue;
        }

        const resolvedCategory = resolveActivityCategory(activity);
        if (!resolvedCategory?.record) {
            continue;
        }

        if (resolvedCategory.kind === 'group') {
            if ((resolvedCategory.record.id || resolvedCategory.record.key) !== parentIdentity) {
                continue;
            }

            addCategoryDuration(
                summaryMap,
                {
                    key: `${parentIdentity}::__unspecified`,
                    label: parentGroup.label,
                    color: parentGroup.color
                },
                getItemDurationMilliseconds(activity)
            );
            continue;
        }

        const childCategory =
            (typeof getCategoryById === 'function'
                ? getCategoryById(resolvedCategory.record.id)
                : null) || getCategoryByKey(resolvedCategory.record.key);
        if (
            !childCategory ||
            (childCategory.groupId || childCategory.groupKey) !==
                (parentGroup.id || parentGroup.key)
        ) {
            continue;
        }

        addCategoryDuration(
            summaryMap,
            {
                key: childCategory.id || childCategory.key,
                compatibilityKey: childCategory.key,
                label: childCategory.label,
                color: childCategory.color
            },
            getItemDurationMilliseconds(activity)
        );
    }

    const entries = [...summaryMap.values()];
    const totalDuration = roundDurationMilliseconds(
        entries.reduce((sum, item) => sum + item.durationMilliseconds, 0)
    );
    const items = summaryItems(entries.filter((item) => item.durationMilliseconds > 0));

    if (items.length === 0) {
        return null;
    }

    return {
        key: parentIdentity,
        compatibilityKey: parentGroup.key,
        label: parentGroup.label,
        items,
        totalDuration
    };
}

export function buildActivitySummaryModel(activities, expandedParentGroupKey = null) {
    const summaryItems = summarizeActivitiesByParentGroup(activities);
    return {
        summaryItems,
        totalDuration: roundDurationMilliseconds(
            activities.reduce((sum, activity) => sum + getItemDurationMilliseconds(activity), 0)
        ),
        totalCount: summaryItems.reduce((sum, item) => sum + item.count, 0),
        expandedGroup: summarizeExpandedChildCategories(activities, expandedParentGroupKey)
    };
}
