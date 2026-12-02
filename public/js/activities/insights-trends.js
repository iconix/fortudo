import { addCategoryDuration } from './summary.js';
import { getInsightCategory } from './insights-category.js';
import { extractDateFromDateTime } from '../utils.js';
import { detectActivityDataIssues, getActivityIdsForIssue } from './insights-issues.js';
import {
    isCompletedActivity,
    getDateRangeInterval,
    getDayInterval,
    getDurationCapableInterval,
    getLastLocalDaysDateRange,
    invalidActivityTouchesInterval,
    getOverlapDurationMilliseconds,
    intervalsOverlap,
    parseLocalDate
} from './insights-intervals.js';
import { roundDurationMilliseconds } from './duration.js';

const DEFAULT_TREND_DAYS = 7;

/**
 * Builds daily activity trend buckets and parent-group category totals.
 * @param {Object} options - Selector inputs.
 * @param {Array<Object>} [options.activities=[]] - Activity records.
 * @param {Date} [options.now=new Date()] - Current date/time.
 * @param {number} [options.days=7] - Number of local days to include.
 * @param {{startDate: string, endDate: string}} [options.dateRange] - Optional range override.
 * @returns {Object} Trend model.
 */
export function buildTrendModel({
    activities = [],
    now = new Date(),
    days = DEFAULT_TREND_DAYS,
    dateRange = null
} = {}) {
    const selectedDateRange = dateRange || getDefaultTrendDateRange(now, days);
    const dailyBuckets = buildDailyBuckets(selectedDateRange);
    const categoryTotals = new Map();

    for (const activityItem of activities.filter(isCompletedActivity)) {
        const activityInterval = getDurationCapableInterval(activityItem);

        if (
            !activityInterval ||
            !intervalsOverlap(activityInterval, getDateRangeInterval(selectedDateRange))
        ) {
            continue;
        }

        const categoryMeta = getInsightCategory(activityItem, { parent: true });

        for (const dailyBucket of dailyBuckets.values()) {
            const bucketInterval = getDayInterval(dailyBucket.date);
            const durationMilliseconds = getOverlapDurationMilliseconds(
                activityItem,
                bucketInterval,
                now
            );

            if (durationMilliseconds <= 0) {
                continue;
            }

            addCategoryDuration(dailyBucket.categorySegments, categoryMeta, durationMilliseconds);
            addCategoryDuration(categoryTotals, categoryMeta, durationMilliseconds);
            dailyBucket.durationMilliseconds += durationMilliseconds;
            dailyBucket.activityCount += 1;
        }
    }

    for (const activityItem of activities.filter(isCompletedActivity)) {
        for (const dailyBucket of dailyBuckets.values()) {
            const bucketInterval = getDayInterval(dailyBucket.date);
            const activityInterval = getDurationCapableInterval(activityItem, now);

            if (
                (activityInterval && intervalsOverlap(activityInterval, bucketInterval)) ||
                invalidActivityTouchesInterval(activityItem, bucketInterval)
            ) {
                dailyBucket.issueActivities.push(activityItem);
            }
        }
    }

    return {
        dateRange: selectedDateRange,
        dailyHours: [...dailyBuckets.values()].map(
            ({ categorySegments, issueActivities, durationMilliseconds, ...bucket }) => {
                const issues = detectActivityDataIssues(issueActivities);
                const affectedActivityIds = new Set(issues.flatMap(getActivityIdsForIssue));

                return {
                    ...bucket,
                    minutes: roundDurationMilliseconds(durationMilliseconds),
                    issueCount: issues.length,
                    affectedActivityCount: affectedActivityIds.size,
                    categorySegments: sortCategoryEntries(categorySegments)
                };
            }
        ),
        categoryTotals: sortCategoryEntries(categoryTotals)
    };
}

/**
 * Gets the default trend range for the last N local days ending at now.
 * @param {Date} [today=new Date()] - Current date/time.
 * @param {number} [days=7] - Number of local days to include.
 * @returns {{startDate: string, endDate: string}} Date range.
 */
export function getDefaultTrendDateRange(today = new Date(), days = DEFAULT_TREND_DAYS) {
    return getLastLocalDaysDateRange(today, days);
}

function buildDailyBuckets(dateRange) {
    const buckets = new Map();
    const cursor = parseLocalDate(dateRange.startDate);
    const endDate = parseLocalDate(dateRange.endDate);

    while (cursor <= endDate) {
        const date = extractDateFromDateTime(cursor);
        buckets.set(date, {
            date,
            durationMilliseconds: 0,
            activityCount: 0,
            categorySegments: new Map(),
            issueActivities: []
        });
        cursor.setDate(cursor.getDate() + 1);
    }

    return buckets;
}

function sortCategoryEntries(categoryMap) {
    return [...categoryMap.values()]
        .map(({ durationMilliseconds, ...entry }) => ({
            ...entry,
            minutes: roundDurationMilliseconds(durationMilliseconds)
        }))
        .sort(
            (left, right) => right.minutes - left.minutes || left.label.localeCompare(right.label)
        );
}
