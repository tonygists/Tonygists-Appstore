"use strict";
/**
 * Shared timestamp parsing & Africa/Lagos formatting utilities.
 * Safely supports ISO 8601 strings, SQLite UTC datetime strings,
 * Unix seconds, Unix milliseconds, Date objects, and Firestore-like { _seconds / seconds } objects.
 * Never returns "Invalid Date" and never substitutes current time for missing dates.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DATE_UNAVAILABLE_LABEL = exports.STORE_TIMEZONE = void 0;
exports.parseTimestamp = parseTimestamp;
exports.normalizeToIsoTimestamp = normalizeToIsoTimestamp;
exports.formatLagosDateTime = formatLagosDateTime;
exports.pickFraudReportTimestamp = pickFraudReportTimestamp;
exports.normalizeFraudStatus = normalizeFraudStatus;
exports.STORE_TIMEZONE = "Africa/Lagos";
exports.DATE_UNAVAILABLE_LABEL = "Date unavailable";
function parseTimestamp(input) {
    if (input === null || input === undefined)
        return null;
    if (input instanceof Date) {
        return Number.isNaN(input.getTime()) ? null : input;
    }
    if (typeof input === "number") {
        if (!Number.isFinite(input) || input <= 0)
            return null;
        // Heuristic: < 1e12 represents seconds (valid until year ~33658); >= 1e12 represents milliseconds
        const ms = input < 1e12 ? input * 1000 : input;
        const d = new Date(ms);
        if (Number.isNaN(d.getTime()))
            return null;
        const year = d.getUTCFullYear();
        return year >= 2000 && year <= 2100 ? d : null;
    }
    if (typeof input === "object") {
        const obj = input;
        if (typeof obj.toDate === "function") {
            try {
                const res = obj.toDate();
                return res instanceof Date && !Number.isNaN(res.getTime()) ? res : null;
            }
            catch {
                return null;
            }
        }
        const rawSec = obj._seconds ?? obj.seconds;
        if (rawSec !== undefined && rawSec !== null) {
            const sec = Number(rawSec);
            const ns = Number(obj._nanoseconds ?? obj.nanoseconds ?? 0);
            if (!Number.isFinite(sec) || sec <= 0)
                return null;
            const ms = sec * 1000 + (Number.isFinite(ns) ? Math.floor(ns / 1_000_000) : 0);
            const d = new Date(ms);
            if (Number.isNaN(d.getTime()))
                return null;
            const year = d.getUTCFullYear();
            return year >= 2000 && year <= 2100 ? d : null;
        }
        return null;
    }
    if (typeof input === "string") {
        const trimmed = input.trim();
        if (!trimmed ||
            trimmed === "null" ||
            trimmed === "undefined" ||
            trimmed.toLowerCase() === "invalid date") {
            return null;
        }
        // Pure numeric string (Unix seconds or ms)
        if (/^\d+(\.\d+)?$/.test(trimmed)) {
            return parseTimestamp(Number(trimmed));
        }
        // SQLite CURRENT_TIMESTAMP style: "YYYY-MM-DD HH:MM:SS" -> treat as UTC
        const sqliteMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/);
        const candidate = sqliteMatch ? `${sqliteMatch[1]}T${sqliteMatch[2]}Z` : trimmed;
        const parsed = new Date(candidate);
        if (Number.isNaN(parsed.getTime()))
            return null;
        const year = parsed.getUTCFullYear();
        return year >= 2000 && year <= 2100 ? parsed : null;
    }
    return null;
}
function normalizeToIsoTimestamp(input) {
    const d = parseTimestamp(input);
    return d ? d.toISOString() : null;
}
function formatLagosDateTime(input, options = {}) {
    const { short = false, fallback = exports.DATE_UNAVAILABLE_LABEL } = options;
    const date = parseTimestamp(input);
    if (!date)
        return fallback;
    try {
        const parts = new Intl.DateTimeFormat("en-GB", {
            timeZone: exports.STORE_TIMEZONE,
            day: "numeric",
            month: short ? "short" : "long",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
        }).formatToParts(date);
        const getPart = (type) => parts.find((p) => p.type === type)?.value || "";
        const day = getPart("day");
        const month = getPart("month");
        const year = getPart("year");
        const hour = getPart("hour");
        const minute = getPart("minute");
        const dayPeriod = getPart("dayPeriod").toUpperCase();
        if (day && month && year && hour && minute) {
            return `${day} ${month} ${year}, ${hour}:${minute}${dayPeriod ? ` ${dayPeriod}` : ""}`;
        }
        return new Intl.DateTimeFormat("en-GB", {
            timeZone: exports.STORE_TIMEZONE,
            day: "numeric",
            month: short ? "short" : "long",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
        }).format(date);
    }
    catch {
        return fallback;
    }
}
function pickFraudReportTimestamp(record) {
    if (!record || typeof record !== "object")
        return null;
    return (record.created_at ??
        record.createdAt ??
        record.submitted_at ??
        record.submittedAt ??
        record.timestamp ??
        null);
}
function normalizeFraudStatus(status) {
    const s = String(status || "").trim().toLowerCase();
    if (s === "reviewing" || s === "under review" || s === "under_review")
        return "Reviewing";
    if (s === "resolved")
        return "Resolved";
    if (s === "rejected" || s === "dismissed")
        return "Rejected";
    return "Pending";
}
