"use strict";
/**
 * Pure Web-Crypto RFC 6238 TOTP, AES-256-GCM Encryption, Salted Recovery Codes & HMAC Token Utilities.
 * Compatible with Cloudflare Workers, Node.js 20+, and Modern Browsers.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOTP_DIGITS = exports.TOTP_PERIOD_SECONDS = exports.TOTP_ISSUER = void 0;
exports.toBase64Url = toBase64Url;
exports.fromBase64Url = fromBase64Url;
exports.timingSafeEqualStr = timingSafeEqualStr;
exports.base32Encode = base32Encode;
exports.base32Decode = base32Decode;
exports.generateTotpSecret = generateTotpSecret;
exports.formatSetupKeyForDisplay = formatSetupKeyForDisplay;
exports.buildOtpAuthUri = buildOtpAuthUri;
exports.generateTotpCodeForStep = generateTotpCodeForStep;
exports.generateTotpCode = generateTotpCode;
exports.verifyTotpCode = verifyTotpCode;
exports.encryptSensitiveText = encryptSensitiveText;
exports.decryptSensitiveText = decryptSensitiveText;
exports.generateRecoveryCodes = generateRecoveryCodes;
exports.normalizeRecoveryCode = normalizeRecoveryCode;
exports.hashRecoveryCode = hashRecoveryCode;
exports.buildHashedRecoveryCodeList = buildHashedRecoveryCodeList;
exports.consumeHashedRecoveryCode = consumeHashedRecoveryCode;
exports.signMfaToken = signMfaToken;
exports.verifyMfaToken = verifyMfaToken;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes ambiguous 0/O/1/I
exports.TOTP_ISSUER = "TonyGists App Store";
exports.TOTP_PERIOD_SECONDS = 30;
exports.TOTP_DIGITS = 6;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
function toBase64Url(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromBase64Url(str) {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}
function timingSafeEqualStr(a, b) {
    const bytesA = textEncoder.encode(a);
    const bytesB = textEncoder.encode(b);
    const maxLen = Math.max(bytesA.length, bytesB.length);
    let diff = bytesA.length ^ bytesB.length;
    for (let i = 0; i < maxLen; i++) {
        diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
    }
    return diff === 0;
}
function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let output = "";
    for (let i = 0; i < bytes.length; i++) {
        value = (value << 8) | bytes[i];
        bits += 8;
        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }
    return output;
}
function base32Decode(input) {
    const clean = String(input || "")
        .toUpperCase()
        .replace(/[\s\-=]+/g, "");
    let bits = 0;
    let value = 0;
    const out = [];
    for (let i = 0; i < clean.length; i++) {
        const idx = BASE32_ALPHABET.indexOf(clean[i]);
        if (idx === -1) {
            throw new Error("Invalid Base32 character in TOTP secret.");
        }
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }
    return new Uint8Array(out);
}
/**
 * Generates a cryptographically secure Base32 secret (default 160-bit / 32 Base32 chars).
 */
function generateTotpSecret(byteLength = 20) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return base32Encode(bytes);
}
function formatSetupKeyForDisplay(secret) {
    const clean = String(secret || "").replace(/\s+/g, "").toUpperCase();
    return clean.match(/.{1,4}/g)?.join(" ") || clean;
}
function buildOtpAuthUri(params) {
    const issuer = params.issuer || exports.TOTP_ISSUER;
    const account = String(params.accountName || "user").trim();
    const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
    const secret = String(params.secret || "").replace(/\s+/g, "").toUpperCase();
    const digits = params.digits || exports.TOTP_DIGITS;
    const period = params.period || exports.TOTP_PERIOD_SECONDS;
    return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${digits}&period=${period}`;
}
async function generateTotpCodeForStep(secret, step, digits = exports.TOTP_DIGITS) {
    const keyBytes = base32Decode(secret);
    const keyBuffer = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength);
    const hmacKey = await crypto.subtle.importKey("raw", keyBuffer, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const counterBuf = new ArrayBuffer(8);
    const view = new DataView(counterBuf);
    const high = Math.floor(step / 0x100000000);
    const low = step >>> 0;
    view.setUint32(0, high, false);
    view.setUint32(4, low, false);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, counterBuf));
    const offset = sig[sig.length - 1] & 0x0f;
    const binary = ((sig[offset] & 0x7f) << 24) |
        ((sig[offset + 1] & 0xff) << 16) |
        ((sig[offset + 2] & 0xff) << 8) |
        (sig[offset + 3] & 0xff);
    const mod = Math.pow(10, digits);
    return String(binary % mod).padStart(digits, "0");
}
async function generateTotpCode(secret, nowMs = Date.now(), periodSeconds = exports.TOTP_PERIOD_SECONDS, digits = exports.TOTP_DIGITS) {
    const step = Math.floor(nowMs / 1000 / periodSeconds);
    return generateTotpCodeForStep(secret, step, digits);
}
async function verifyTotpCode(secret, rawCode, options) {
    const code = String(rawCode || "").replace(/\s+/g, "");
    const digits = options?.digits ?? exports.TOTP_DIGITS;
    if (!new RegExp(`^\\d{${digits}}$`).test(code)) {
        return { valid: false };
    }
    const periodSeconds = options?.periodSeconds ?? exports.TOTP_PERIOD_SECONDS;
    const window = options?.window ?? 1;
    const nowMs = options?.nowMs ?? Date.now();
    const currentStep = Math.floor(nowMs / 1000 / periodSeconds);
    for (let offset = -window; offset <= window; offset++) {
        const candidateStep = currentStep + offset;
        if (candidateStep < 0)
            continue;
        const expected = await generateTotpCodeForStep(secret, candidateStep, digits);
        if (timingSafeEqualStr(code, expected)) {
            if (typeof options?.minStepExclusive === "number" &&
                options.minStepExclusive >= 0 &&
                candidateStep <= options.minStepExclusive) {
                return { valid: false, replayed: true, matchedStep: candidateStep };
            }
            return { valid: true, matchedStep: candidateStep };
        }
    }
    return { valid: false };
}
async function deriveAes256Key(masterSecret) {
    const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(`${masterSecret}::tonygists-mfa-aes256gcm-v1`));
    return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptSensitiveText(plaintext, masterSecret) {
    const key = await deriveAes256Key(masterSecret);
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, textEncoder.encode(plaintext)));
    return `v1:${toBase64Url(iv)}:${toBase64Url(encrypted)}`;
}
async function decryptSensitiveText(ciphertext, masterSecret) {
    const parts = String(ciphertext || "").split(":");
    if (parts.length !== 3 || parts[0] !== "v1") {
        throw new Error("Unsupported encrypted secret format.");
    }
    const iv = fromBase64Url(parts[1]);
    const ivBuffer = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength);
    const payload = fromBase64Url(parts[2]);
    const payloadBuffer = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
    const key = await deriveAes256Key(masterSecret);
    const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv: ivBuffer }, key, payloadBuffer);
    return textDecoder.decode(decrypted);
}
function generateRecoveryCodes(count = 10) {
    const codes = [];
    const seen = new Set();
    while (codes.length < count) {
        const raw = new Uint8Array(8);
        crypto.getRandomValues(raw);
        let chars = "";
        for (let i = 0; i < 8; i++) {
            chars += RECOVERY_ALPHABET[raw[i] % RECOVERY_ALPHABET.length];
        }
        const formatted = `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
        if (!seen.has(formatted)) {
            seen.add(formatted);
            codes.push(formatted);
        }
    }
    return codes;
}
function normalizeRecoveryCode(input) {
    return String(input || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .trim();
}
async function hashRecoveryCode(code, existingSalt) {
    const normalized = normalizeRecoveryCode(code);
    let salt = existingSalt;
    if (!salt) {
        const saltBytes = new Uint8Array(16);
        crypto.getRandomValues(saltBytes);
        salt = toBase64Url(saltBytes);
    }
    const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(`${salt}:${normalized}:tonygists-recovery-v1`));
    return {
        salt,
        hash: toBase64Url(new Uint8Array(digest)),
    };
}
async function buildHashedRecoveryCodeList(plaintextCodes) {
    const list = [];
    for (const code of plaintextCodes) {
        const { salt, hash } = await hashRecoveryCode(code);
        list.push({ salt, hash, used: false, usedAt: null });
    }
    return list;
}
async function consumeHashedRecoveryCode(stored, candidateCode) {
    const normalized = normalizeRecoveryCode(candidateCode);
    if (normalized.length < 6) {
        return {
            matched: false,
            updatedList: stored,
            remainingCount: stored.filter((c) => !c.used).length,
        };
    }
    let matchedIdx = -1;
    for (let i = 0; i < stored.length; i++) {
        const item = stored[i];
        if (!item || item.used || !item.salt || !item.hash)
            continue;
        const { hash } = await hashRecoveryCode(normalized, item.salt);
        if (timingSafeEqualStr(hash, item.hash)) {
            matchedIdx = i;
            break;
        }
    }
    if (matchedIdx === -1) {
        return {
            matched: false,
            updatedList: stored,
            remainingCount: stored.filter((c) => !c.used).length,
        };
    }
    const nowIso = new Date().toISOString();
    const updatedList = stored.map((item, idx) => idx === matchedIdx ? { ...item, used: true, usedAt: nowIso } : item);
    return {
        matched: true,
        updatedList,
        remainingCount: updatedList.filter((c) => !c.used).length,
    };
}
async function deriveHmacKey(masterSecret) {
    const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(`${masterSecret}::tonygists-mfa-hmac-v1`));
    return crypto.subtle.importKey("raw", digest, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function signMfaToken(payload, masterSecret) {
    const payloadBytes = textEncoder.encode(JSON.stringify(payload));
    const payloadB64 = toBase64Url(payloadBytes);
    const key = await deriveHmacKey(masterSecret);
    const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, textEncoder.encode(`mfa1.${payloadB64}`)));
    return `mfa1.${payloadB64}.${toBase64Url(sig)}`;
}
async function verifyMfaToken(token, masterSecret) {
    try {
        const parts = String(token || "").trim().split(".");
        if (parts.length !== 3 || parts[0] !== "mfa1")
            return null;
        const [, payloadB64, sigB64] = parts;
        const key = await deriveHmacKey(masterSecret);
        const sigBytes = fromBase64Url(sigB64);
        const sigBuffer = sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength);
        const valid = await crypto.subtle.verify("HMAC", key, sigBuffer, textEncoder.encode(`mfa1.${payloadB64}`));
        if (!valid)
            return null;
        const payload = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64)));
        if (!payload || typeof payload !== "object")
            return null;
        const nowSec = Math.floor(Date.now() / 1000);
        if (typeof payload.exp === "number" && payload.exp < nowSec) {
            return null;
        }
        return payload;
    }
    catch {
        return null;
    }
}
