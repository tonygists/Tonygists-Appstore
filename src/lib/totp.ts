/**
 * Pure Web-Crypto RFC 6238 TOTP, AES-256-GCM Encryption, Salted Recovery Codes & HMAC Token Utilities.
 * Compatible with Cloudflare Workers, Node.js 20+, and Modern Browsers.
 */

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes ambiguous 0/O/1/I

export const TOTP_ISSUER = "TonyGists App Store";
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bytesA = textEncoder.encode(a);
  const bytesB = textEncoder.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

export function base32Encode(bytes: Uint8Array): string {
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

export function base32Decode(input: string): Uint8Array {
  const clean = String(input || "")
    .toUpperCase()
    .replace(/[\s\-=]+/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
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
export function generateTotpSecret(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base32Encode(bytes);
}

export function formatSetupKeyForDisplay(secret: string): string {
  const clean = String(secret || "").replace(/\s+/g, "").toUpperCase();
  return clean.match(/.{1,4}/g)?.join(" ") || clean;
}

export function buildOtpAuthUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
  digits?: number;
  period?: number;
}): string {
  const issuer = params.issuer || TOTP_ISSUER;
  const account = String(params.accountName || "user").trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const secret = String(params.secret || "").replace(/\s+/g, "").toUpperCase();
  const digits = params.digits || TOTP_DIGITS;
  const period = params.period || TOTP_PERIOD_SECONDS;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${digits}&period=${period}`;
}

export async function generateTotpCodeForStep(
  secret: string,
  step: number,
  digits = TOTP_DIGITS
): Promise<string> {
  const keyBytes = base32Decode(secret);
  const keyBuffer = keyBytes.buffer.slice(keyBytes.byteOffset, keyBytes.byteOffset + keyBytes.byteLength) as ArrayBuffer;
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    keyBuffer,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(step / 0x100000000);
  const low = step >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, counterBuf));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  const mod = Math.pow(10, digits);
  return String(binary % mod).padStart(digits, "0");
}

export async function generateTotpCode(
  secret: string,
  nowMs = Date.now(),
  periodSeconds = TOTP_PERIOD_SECONDS,
  digits = TOTP_DIGITS
): Promise<string> {
  const step = Math.floor(nowMs / 1000 / periodSeconds);
  return generateTotpCodeForStep(secret, step, digits);
}

export async function verifyTotpCode(
  secret: string,
  rawCode: string,
  options?: {
    window?: number;
    periodSeconds?: number;
    digits?: number;
    nowMs?: number;
    minStepExclusive?: number;
  }
): Promise<{ valid: boolean; matchedStep?: number; replayed?: boolean }> {
  const code = String(rawCode || "").replace(/\s+/g, "");
  const digits = options?.digits ?? TOTP_DIGITS;
  if (!new RegExp(`^\\d{${digits}}$`).test(code)) {
    return { valid: false };
  }

  const periodSeconds = options?.periodSeconds ?? TOTP_PERIOD_SECONDS;
  const window = options?.window ?? 1;
  const nowMs = options?.nowMs ?? Date.now();
  const currentStep = Math.floor(nowMs / 1000 / periodSeconds);

  for (let offset = -window; offset <= window; offset++) {
    const candidateStep = currentStep + offset;
    if (candidateStep < 0) continue;
    const expected = await generateTotpCodeForStep(secret, candidateStep, digits);
    if (timingSafeEqualStr(code, expected)) {
      if (
        typeof options?.minStepExclusive === "number" &&
        options.minStepExclusive >= 0 &&
        candidateStep <= options.minStepExclusive
      ) {
        return { valid: false, replayed: true, matchedStep: candidateStep };
      }
      return { valid: true, matchedStep: candidateStep };
    }
  }
  return { valid: false };
}

async function deriveAes256Key(masterSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(`${masterSecret}::tonygists-mfa-aes256gcm-v1`)
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptSensitiveText(plaintext: string, masterSecret: string): Promise<string> {
  const key = await deriveAes256Key(masterSecret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, textEncoder.encode(plaintext))
  );
  return `v1:${toBase64Url(iv)}:${toBase64Url(encrypted)}`;
}

export async function decryptSensitiveText(ciphertext: string, masterSecret: string): Promise<string> {
  const parts = String(ciphertext || "").split(":");
  if (parts.length !== 3 || parts[0] !== "v1") {
    throw new Error("Unsupported encrypted secret format.");
  }
  const iv = fromBase64Url(parts[1]);
  const ivBuffer = iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer;
  const payload = fromBase64Url(parts[2]);
  const payloadBuffer = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) as ArrayBuffer;
  const key = await deriveAes256Key(masterSecret);
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: ivBuffer },
    key,
    payloadBuffer
  );
  return textDecoder.decode(decrypted);
}

export interface StoredRecoveryCode {
  salt: string;
  hash: string;
  used: boolean;
  usedAt?: string | null;
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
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

export function normalizeRecoveryCode(input: string): string {
  return String(input || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

export async function hashRecoveryCode(code: string, existingSalt?: string): Promise<{ salt: string; hash: string }> {
  const normalized = normalizeRecoveryCode(code);
  let salt = existingSalt;
  if (!salt) {
    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    salt = toBase64Url(saltBytes);
  }
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(`${salt}:${normalized}:tonygists-recovery-v1`)
  );
  return {
    salt,
    hash: toBase64Url(new Uint8Array(digest)),
  };
}

export async function buildHashedRecoveryCodeList(plaintextCodes: string[]): Promise<StoredRecoveryCode[]> {
  const list: StoredRecoveryCode[] = [];
  for (const code of plaintextCodes) {
    const { salt, hash } = await hashRecoveryCode(code);
    list.push({ salt, hash, used: false, usedAt: null });
  }
  return list;
}

export async function consumeHashedRecoveryCode(
  stored: StoredRecoveryCode[],
  candidateCode: string
): Promise<{ matched: boolean; updatedList: StoredRecoveryCode[]; remainingCount: number }> {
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
    if (!item || item.used || !item.salt || !item.hash) continue;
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
  const updatedList = stored.map((item, idx) =>
    idx === matchedIdx ? { ...item, used: true, usedAt: nowIso } : item
  );
  return {
    matched: true,
    updatedList,
    remainingCount: updatedList.filter((c) => !c.used).length,
  };
}

async function deriveHmacKey(masterSecret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(`${masterSecret}::tonygists-mfa-hmac-v1`)
  );
  return crypto.subtle.importKey("raw", digest, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signMfaToken(payload: Record<string, any>, masterSecret: string): Promise<string> {
  const payloadBytes = textEncoder.encode(JSON.stringify(payload));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await deriveHmacKey(masterSecret);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, textEncoder.encode(`mfa1.${payloadB64}`)));
  return `mfa1.${payloadB64}.${toBase64Url(sig)}`;
}

export async function verifyMfaToken<T = Record<string, any>>(
  token: string,
  masterSecret: string
): Promise<T | null> {
  try {
    const parts = String(token || "").trim().split(".");
    if (parts.length !== 3 || parts[0] !== "mfa1") return null;
    const [, payloadB64, sigB64] = parts;
    const key = await deriveHmacKey(masterSecret);
    const sigBytes = fromBase64Url(sigB64);
    const sigBuffer = sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer;
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      textEncoder.encode(`mfa1.${payloadB64}`)
    );
    if (!valid) return null;
    const payload = JSON.parse(textDecoder.decode(fromBase64Url(payloadB64)));
    if (!payload || typeof payload !== "object") return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === "number" && payload.exp < nowSec) {
      return null;
    }
    return payload as T;
  } catch {
    return null;
  }
}
