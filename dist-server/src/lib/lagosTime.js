"use strict";
/**
 * Deterministic Africa/Lagos (WAT, UTC+1, zero DST) Date Range & Time-Series Utilities.
 * Shared across Cloudflare Workers, Express Node.js, and React client analytics.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LAGOS_OFFSET_MS = exports.LAGOS_TIMEZONE = void 0;
exports.getLagosDateComponents = getLagosDateComponents;
exports.getLagosDateString = getLagosDateString;
exports.isValidYyyyMmDd = isValidYyyyMmDd;
exports.getLagosMidnightUtc = getLagosMidnightUtc;
exports.getLagosEndOfDayInclusiveUtc = getLagosEndOfDayInclusiveUtc;
exports.getLagosEndOfDayExclusiveUtc = getLagosEndOfDayExclusiveUtc;
exports.getLagosQuickBoundaries = getLagosQuickBoundaries;
exports.resolveLagosDateRange = resolveLagosDateRange;
exports.getBucketKeyForTimestamp = getBucketKeyForTimestamp;
exports.LAGOS_TIMEZONE = "Africa/Lagos";
exports.LAGOS_OFFSET_MS = 60 * 60 * 1000; // UTC+1 fixed (Nigeria does not observe DST)
function getLagosDateComponents(utcMs) {
    const shifted = new Date(utcMs + exports.LAGOS_OFFSET_MS);
    return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate(),
        hour: shifted.getUTCHours(),
        minute: shifted.getUTCMinutes(),
        second: shifted.getUTCSeconds(),
    };
}
function getLagosDateString(utcMs = Date.now()) {
    const c = getLagosDateComponents(utcMs);
    return `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")}`;
}
function isValidYyyyMmDd(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr))
        return false;
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}
/**
 * Returns UTC epoch milliseconds corresponding to 00:00:00.000 Africa/Lagos on YYYY-MM-DD.
 */
function getLagosMidnightUtc(dateStr) {
    const clean = String(dateStr || "").trim().slice(0, 10);
    if (!isValidYyyyMmDd(clean))
        return 0;
    const [y, m, d] = clean.split("-").map(Number);
    return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - exports.LAGOS_OFFSET_MS;
}
/**
 * Returns UTC epoch milliseconds corresponding to 23:59:59.999 Africa/Lagos on YYYY-MM-DD.
 */
function getLagosEndOfDayInclusiveUtc(dateStr) {
    const start = getLagosMidnightUtc(dateStr);
    if (!start && !isValidYyyyMmDd(dateStr))
        return 0;
    return start + 86_400_000 - 1;
}
/**
 * Returns UTC epoch milliseconds corresponding to 00:00:00.000 Africa/Lagos of the NEXT day
 * (exclusive upper bound: eventMs < endExclusiveMs).
 */
function getLagosEndOfDayExclusiveUtc(dateStr) {
    const start = getLagosMidnightUtc(dateStr);
    if (!start && !isValidYyyyMmDd(dateStr))
        return 0;
    return start + 86_400_000;
}
function formatDayShortLabel(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function formatDayMediumLabel(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
function formatMonthLabel(year, month) {
    const dt = new Date(Date.UTC(year, month - 1, 1));
    return dt.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}
function addDaysToYyyyMmDd(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}
function getLagosQuickBoundaries(nowMs = Date.now()) {
    const todayStr = getLagosDateString(nowMs);
    const comp = getLagosDateComponents(nowMs);
    const todayStartMs = getLagosMidnightUtc(todayStr);
    const todayEndMs = todayStartMs + 86_400_000;
    const weekStartStr = addDaysToYyyyMmDd(todayStr, -6);
    const weekStartMs = getLagosMidnightUtc(weekStartStr);
    const monthStartStr = `${comp.year}-${String(comp.month).padStart(2, "0")}-01`;
    const monthStartMs = getLagosMidnightUtc(monthStartStr);
    const thirtyDaysStartStr = addDaysToYyyyMmDd(todayStr, -29);
    const thirtyDaysStartMs = getLagosMidnightUtc(thirtyDaysStartStr);
    return {
        todayStr,
        todayStartMs,
        todayEndMs,
        weekStartStr,
        weekStartMs,
        monthStartStr,
        monthStartMs,
        thirtyDaysStartStr,
        thirtyDaysStartMs,
    };
}
/**
 * Resolves any analytics filter range into strict [startMs, endMs) Africa/Lagos boundaries
 * and generates complete chronological chart buckets.
 */
function resolveLagosDateRange(rawTimeRange, rawStartDate, rawEndDate, nowMs = Date.now()) {
    const normalized = String(rawTimeRange || "all").trim().toLowerCase();
    const todayStr = getLagosDateString(nowMs);
    const comp = getLagosDateComponents(nowMs);
    const todayStartMs = getLagosMidnightUtc(todayStr);
    const tomorrowStartMs = todayStartMs + 86_400_000;
    let startDateStr = todayStr;
    let endDateStr = todayStr;
    let startMs = 0;
    let endMs = tomorrowStartMs;
    let isSingleDay = false;
    let granularity = "day";
    let label = "All Time";
    let resolvedRange = normalized || "all";
    let error;
    if (normalized === "today" || normalized === "24hrs") {
        resolvedRange = "today";
        startDateStr = todayStr;
        endDateStr = todayStr;
        startMs = todayStartMs;
        endMs = tomorrowStartMs;
        isSingleDay = true;
        granularity = "hour";
        label = `Today (${formatDayMediumLabel(todayStr)})`;
    }
    else if (normalized === "yesterday") {
        resolvedRange = "yesterday";
        const yStr = addDaysToYyyyMmDd(todayStr, -1);
        startDateStr = yStr;
        endDateStr = yStr;
        startMs = getLagosMidnightUtc(yStr);
        endMs = getLagosEndOfDayExclusiveUtc(yStr);
        isSingleDay = true;
        granularity = "hour";
        label = `Yesterday (${formatDayMediumLabel(yStr)})`;
    }
    else if (normalized === "7days" || normalized === "7d" || normalized === "last_7_days") {
        resolvedRange = "7days";
        startDateStr = addDaysToYyyyMmDd(todayStr, -6);
        endDateStr = todayStr;
        startMs = getLagosMidnightUtc(startDateStr);
        endMs = tomorrowStartMs;
        granularity = "day";
        label = "Last 7 Days";
    }
    else if (normalized === "30days" || normalized === "30d" || normalized === "last_30_days") {
        resolvedRange = "30days";
        startDateStr = addDaysToYyyyMmDd(todayStr, -29);
        endDateStr = todayStr;
        startMs = getLagosMidnightUtc(startDateStr);
        endMs = tomorrowStartMs;
        granularity = "day";
        label = "Last 30 Days";
    }
    else if (normalized === "90days" || normalized === "90d" || normalized === "last_90_days") {
        resolvedRange = "90days";
        startDateStr = addDaysToYyyyMmDd(todayStr, -89);
        endDateStr = todayStr;
        startMs = getLagosMidnightUtc(startDateStr);
        endMs = tomorrowStartMs;
        granularity = "day";
        label = "Last 90 Days";
    }
    else if (normalized === "this_month") {
        resolvedRange = "this_month";
        startDateStr = `${comp.year}-${String(comp.month).padStart(2, "0")}-01`;
        endDateStr = todayStr;
        startMs = getLagosMidnightUtc(startDateStr);
        endMs = tomorrowStartMs;
        granularity = "day";
        label = `This Month (${formatMonthLabel(comp.year, comp.month)})`;
    }
    else if (normalized === "last_month" || normalized === "last_month_calendar") {
        resolvedRange = "last_month_calendar";
        let prevYear = comp.year;
        let prevMonth = comp.month - 1;
        if (prevMonth < 1) {
            prevMonth = 12;
            prevYear -= 1;
        }
        const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
        startDateStr = `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`;
        endDateStr = `${prevYear}-${String(prevMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
        startMs = getLagosMidnightUtc(startDateStr);
        endMs = getLagosEndOfDayExclusiveUtc(endDateStr);
        granularity = "day";
        label = `Last Month (${formatMonthLabel(prevYear, prevMonth)})`;
    }
    else if (normalized === "this_year") {
        resolvedRange = "this_year";
        startDateStr = `${comp.year}-01-01`;
        endDateStr = todayStr;
        startMs = getLagosMidnightUtc(startDateStr);
        endMs = tomorrowStartMs;
        granularity = "month";
        label = `This Year (${comp.year})`;
    }
    else if (normalized === "custom") {
        resolvedRange = "custom";
        const sRaw = String(rawStartDate || "").trim().slice(0, 10);
        const eRaw = String(rawEndDate || "").trim().slice(0, 10);
        if (!sRaw && !eRaw) {
            error = "Please select both a start date and an end date.";
            startDateStr = todayStr;
            endDateStr = todayStr;
            startMs = todayStartMs;
            endMs = tomorrowStartMs;
        }
        else {
            let sValid = sRaw && isValidYyyyMmDd(sRaw) ? sRaw : eRaw;
            let eValid = eRaw && isValidYyyyMmDd(eRaw) ? eRaw : sRaw;
            if (!sValid || !eValid || !isValidYyyyMmDd(sValid) || !isValidYyyyMmDd(eValid)) {
                error = "Invalid custom date format. Expected YYYY-MM-DD.";
                startDateStr = todayStr;
                endDateStr = todayStr;
                startMs = todayStartMs;
                endMs = tomorrowStartMs;
            }
            else {
                if (sValid > eValid) {
                    const tmp = sValid;
                    sValid = eValid;
                    eValid = tmp;
                }
                startDateStr = sValid;
                endDateStr = eValid;
                startMs = getLagosMidnightUtc(startDateStr);
                endMs = getLagosEndOfDayExclusiveUtc(endDateStr);
                const spanDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000));
                if (spanDays === 1) {
                    isSingleDay = true;
                    granularity = "hour";
                }
                else if (spanDays > 92) {
                    granularity = "month";
                }
                else {
                    granularity = "day";
                }
                label =
                    startDateStr === endDateStr
                        ? formatDayMediumLabel(startDateStr)
                        : `${formatDayMediumLabel(startDateStr)} - ${formatDayMediumLabel(endDateStr)}`;
            }
        }
    }
    else {
        resolvedRange = "all";
        startDateStr = addDaysToYyyyMmDd(todayStr, -13);
        endDateStr = todayStr;
        startMs = 0;
        endMs = tomorrowStartMs;
        granularity = "day";
        label = "All Time";
    }
    // Generate complete chronological buckets for charts
    const buckets = [];
    if (granularity === "hour" && isSingleDay) {
        for (let h = 0; h < 24; h++) {
            const hourStr = String(h).padStart(2, "0");
            const bStart = startMs + h * 3600_000;
            buckets.push({
                key: `${startDateStr} ${hourStr}:00`,
                label: `${hourStr}:00`,
                startMs: bStart,
                endMs: bStart + 3600_000,
            });
        }
    }
    else if (granularity === "month") {
        const [sy, sm] = startDateStr.split("-").map(Number);
        const [ey, em] = endDateStr.split("-").map(Number);
        let cy = sy;
        let cm = sm;
        let guard = 0;
        while ((cy < ey || (cy === ey && cm <= em)) && guard < 36) {
            guard++;
            const mKey = `${cy}-${String(cm).padStart(2, "0")}`;
            const mStartStr = `${mKey}-01`;
            const lastDay = new Date(Date.UTC(cy, cm, 0)).getUTCDate();
            const mEndStr = `${mKey}-${String(lastDay).padStart(2, "0")}`;
            buckets.push({
                key: mKey,
                label: formatMonthLabel(cy, cm).split(" ")[0],
                startMs: getLagosMidnightUtc(mStartStr),
                endMs: getLagosEndOfDayExclusiveUtc(mEndStr),
            });
            cm++;
            if (cm > 12) {
                cm = 1;
                cy++;
            }
        }
    }
    else {
        // Daily buckets (cap at 95 days so multi-year ranges stay legible)
        let cursorStr = startDateStr;
        const totalDays = Math.max(1, Math.round((getLagosEndOfDayExclusiveUtc(endDateStr) - getLagosMidnightUtc(startDateStr)) / 86_400_000));
        if (totalDays > 92) {
            cursorStr = addDaysToYyyyMmDd(endDateStr, -91);
        }
        let guard = 0;
        while (cursorStr <= endDateStr && guard < 95) {
            guard++;
            const bStart = getLagosMidnightUtc(cursorStr);
            buckets.push({
                key: cursorStr,
                label: formatDayShortLabel(cursorStr),
                startMs: bStart,
                endMs: bStart + 86_400_000,
            });
            cursorStr = addDaysToYyyyMmDd(cursorStr, 1);
        }
    }
    return {
        timeRange: resolvedRange,
        label,
        timezone: exports.LAGOS_TIMEZONE,
        startMs,
        endMs,
        startIso: new Date(startMs).toISOString(),
        endIso: new Date(endMs).toISOString(),
        startDateStr,
        endDateStr,
        isSingleDay,
        granularity,
        buckets,
        ...(error ? { error } : {}),
    };
}
/**
 * Formats bucket key for an arbitrary timestamp matching a resolved LagosDateRange.
 */
function getBucketKeyForTimestamp(utcMs, range) {
    const c = getLagosDateComponents(utcMs);
    if (range.granularity === "hour") {
        return `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")} ${String(c.hour).padStart(2, "0")}:00`;
    }
    if (range.granularity === "month") {
        return `${c.year}-${String(c.month).padStart(2, "0")}`;
    }
    return `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")}`;
}
