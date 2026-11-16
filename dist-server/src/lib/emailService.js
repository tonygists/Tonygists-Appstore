"use strict";
/**
 * Centralized Transactional Resend Email Service
 * Compatible with both Cloudflare Workers / Pages Functions (`env`) and Node.js / Express (`process.env`).
 * Uses only Web standard `fetch` and `AbortController` — zero Node-only imports.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_RESEND_FROM_EMAIL = exports.PERSONAL_WEBMAIL_REGEX = exports.EMAIL_REGEX = void 0;
exports.normalizeSecretValue = normalizeSecretValue;
exports.extractEmailAddress = extractEmailAddress;
exports.escapeEmailHtml = escapeEmailHtml;
exports.resolveResendConfig = resolveResendConfig;
exports.buildTransactionalEmailHtml = buildTransactionalEmailHtml;
exports.sendResendEmail = sendResendEmail;
exports.EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
exports.PERSONAL_WEBMAIL_REGEX = /@(gmail\.com|yahoo\.com|hotmail\.com|outlook\.com|aol\.com|icloud\.com)$/i;
exports.DEFAULT_RESEND_FROM_EMAIL = "Tonygists Support <support@tonygists.name.ng>";
function normalizeSecretValue(raw) {
    if (raw === null || raw === undefined)
        return "";
    let s = String(raw).trim();
    // Strip accidental surrounding quotes from dashboard/dotenv copy-paste
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        s = s.slice(1, -1).trim();
    }
    return s;
}
function extractEmailAddress(fromHeader) {
    const angleMatch = String(fromHeader || "").match(/<([^>]+)>/);
    return (angleMatch ? angleMatch[1] : String(fromHeader || "")).trim().toLowerCase();
}
function escapeEmailHtml(value) {
    return String(value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
/**
 * Resolves Resend credentials safely from Cloudflare Worker `env` and (in Node) `process.env`.
 * Never returns raw API keys in diagnostics — only booleans, format validity, and binding source names.
 */
function resolveResendConfig(env, explicitRuntimeLabel) {
    const procEnv = typeof process !== "undefined" && process?.env ? process.env : {};
    const candidateKeyPairs = [
        ["env.RESEND_API_KEY", env?.RESEND_API_KEY],
        ["env.RESEND_KEY", env?.RESEND_KEY],
        ["env.RESEND_SECRET", env?.RESEND_SECRET],
        ["env.EMAIL_API_KEY", env?.EMAIL_API_KEY],
        ["process.env.RESEND_API_KEY", procEnv.RESEND_API_KEY],
        ["process.env.RESEND_KEY", procEnv.RESEND_KEY],
    ];
    let apiKey = "";
    let secretBindingSource = null;
    for (const [sourceName, rawVal] of candidateKeyPairs) {
        const cleaned = normalizeSecretValue(rawVal);
        if (cleaned) {
            apiKey = cleaned;
            secretBindingSource = sourceName;
            break;
        }
    }
    const rawFrom = normalizeSecretValue(env?.RESEND_FROM_EMAIL) ||
        normalizeSecretValue(env?.RESEND_SENDER_EMAIL) ||
        normalizeSecretValue(env?.EMAIL_FROM) ||
        normalizeSecretValue(procEnv.RESEND_FROM_EMAIL) ||
        normalizeSecretValue(procEnv.RESEND_SENDER_EMAIL) ||
        exports.DEFAULT_RESEND_FROM_EMAIL;
    const senderAddress = extractEmailAddress(rawFrom);
    const senderFormatValid = exports.EMAIL_REGEX.test(senderAddress);
    const senderDomainValid = senderFormatValid && !exports.PERSONAL_WEBMAIL_REGEX.test(senderAddress);
    const hasKey = Boolean(apiKey);
    const keyFormatValid = hasKey && apiKey.startsWith("re_") && apiKey.length >= 10;
    const status = !hasKey
        ? "NOT_CONFIGURED"
        : keyFormatValid
            ? "CONFIGURED"
            : "INVALID_FORMAT";
    let runtimeEnvironment = explicitRuntimeLabel || "";
    if (!runtimeEnvironment) {
        if (env && (env.DB || env.APPS_BUCKET || env.BUCKET)) {
            runtimeEnvironment =
                typeof process !== "undefined" && process?.versions?.node
                    ? "Node / Local Worker Simulation"
                    : "Cloudflare Worker / Pages Function";
        }
        else {
            runtimeEnvironment = "Express / Node Server";
        }
    }
    return {
        apiKey,
        hasKey,
        keyFormatValid,
        status,
        secretBindingSource,
        fromEmail: rawFrom,
        senderAddress,
        senderFormatValid,
        senderDomainValid,
        runtimeEnvironment,
        bindingPresence: {
            RESEND_API_KEY: Boolean(normalizeSecretValue(env?.RESEND_API_KEY ?? procEnv.RESEND_API_KEY)),
            RESEND_FROM_EMAIL: Boolean(normalizeSecretValue(env?.RESEND_FROM_EMAIL ?? env?.RESEND_SENDER_EMAIL ?? procEnv.RESEND_FROM_EMAIL ?? procEnv.RESEND_SENDER_EMAIL)),
            DB: Boolean(env?.DB),
            APPS_BUCKET: Boolean(env?.APPS_BUCKET),
            BUCKET: Boolean(env?.BUCKET),
            R2_PUBLIC_URL: Boolean(normalizeSecretValue(env?.R2_PUBLIC_URL ?? procEnv.R2_PUBLIC_URL)),
        },
    };
}
function buildTransactionalEmailHtml(opts) {
    const toneStyles = opts.highlightTone === "rose"
        ? "color:#9f1239;background-color:#fff1f2;border:2px dashed #fb7185;"
        : opts.highlightTone === "emerald"
            ? "color:#065f46;background-color:#ecfdf5;border:2px dashed #34d399;"
            : "color:#1e1b4b;background-color:#eef2ff;border:2px dashed #818cf8;";
    const codeBlock = opts.highlightCode
        ? `<div style="text-align:center;margin:24px 0;">
         <span style="font-size:30px;font-weight:800;letter-spacing:6px;padding:12px 24px;border-radius:10px;display:inline-block;${toneStyles}">${escapeEmailHtml(opts.highlightCode)}</span>
       </div>`
        : "";
    return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
      <div style="border-bottom:1px solid #e2e8f0;padding-bottom:16px;margin-bottom:20px;">
        <h2 style="margin:0;font-size:18px;color:#1e293b;">${escapeEmailHtml(opts.title)}</h2>
        ${opts.subtitle ? `<p style="margin:6px 0 0;font-size:12px;color:#64748b;">${escapeEmailHtml(opts.subtitle)}</p>` : ""}
      </div>
      <div style="font-size:14px;line-height:1.65;color:#1e293b;white-space:pre-wrap;">${escapeEmailHtml(opts.bodyText)}</div>
      ${codeBlock}
      <div style="margin-top:28px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">
        ${escapeEmailHtml(opts.footerText || "Tonygists App Store • Automated Notification Service")}
      </div>
    </div>
  `.trim();
}
/**
 * Dispatches an email through the official Resend REST API with validation,
 * timeout protection, idempotency support, and precise provider error propagation.
 */
async function sendResendEmail(params) {
    const { config } = params;
    if (!config.hasKey) {
        return {
            ok: false,
            httpStatus: 500,
            resendEmailId: null,
            errorCode: "RESEND_SECRET_NOT_BOUND",
            errorMessage: `Email service secret is not bound to this ${config.runtimeEnvironment} instance. ` +
                `Verify RESEND_API_KEY is added to the active Cloudflare Pages/Worker environment (Production vs Preview) and redeploy.`,
        };
    }
    if (!config.keyFormatValid) {
        return {
            ok: false,
            httpStatus: 500,
            resendEmailId: null,
            errorCode: "INVALID_API_KEY_FORMAT",
            errorMessage: `RESEND_API_KEY is bound (${config.secretBindingSource || "env"}) but its value does not match a valid Resend key format (must start with "re_").`,
        };
    }
    if (!config.senderFormatValid) {
        return {
            ok: false,
            httpStatus: 500,
            resendEmailId: null,
            errorCode: "INVALID_SENDER_EMAIL",
            errorMessage: `Invalid RESEND_FROM_EMAIL configured on server ("${config.fromEmail}").`,
        };
    }
    if (!config.senderDomainValid) {
        return {
            ok: false,
            httpStatus: 500,
            resendEmailId: null,
            errorCode: "UNVERIFIED_SENDER_DOMAIN",
            errorMessage: `RESEND_FROM_EMAIL ("${config.senderAddress}") must use your verified Resend domain rather than a personal webmail address.`,
        };
    }
    const recipients = (Array.isArray(params.to) ? params.to : [params.to])
        .map((r) => String(r || "").trim().toLowerCase())
        .filter(Boolean);
    if (recipients.length === 0 || recipients.some((r) => !exports.EMAIL_REGEX.test(r))) {
        return {
            ok: false,
            httpStatus: 400,
            resendEmailId: null,
            errorCode: "INVALID_RECIPIENT",
            errorMessage: "Please provide a valid recipient email address.",
        };
    }
    const cleanSubject = String(params.subject || "").replace(/[\r\n]+/g, " ").trim();
    const cleanText = String(params.text || "").trim();
    if (!cleanSubject || cleanSubject.length > 200) {
        return {
            ok: false,
            httpStatus: 400,
            resendEmailId: null,
            errorCode: "INVALID_SUBJECT",
            errorMessage: "Please provide a valid email subject (1-200 characters).",
        };
    }
    if (!cleanText || cleanText.length > 15000) {
        return {
            ok: false,
            httpStatus: 400,
            resendEmailId: null,
            errorCode: "INVALID_BODY",
            errorMessage: "Please provide a valid email message body.",
        };
    }
    const headers = {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
    };
    if (params.idempotencyKey) {
        headers["Idempotency-Key"] = params.idempotencyKey;
    }
    const payload = {
        from: config.fromEmail,
        to: recipients,
        subject: cleanSubject,
        text: cleanText,
        html: params.html || buildTransactionalEmailHtml({ title: cleanSubject, bodyText: cleanText }),
    };
    if (params.replyTo && exports.EMAIL_REGEX.test(extractEmailAddress(params.replyTo))) {
        payload.reply_to = params.replyTo;
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutMs = params.timeoutMs ?? 15000;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const resendRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers,
            body: JSON.stringify(payload),
            ...(controller ? { signal: controller.signal } : {}),
        });
        const resText = await resendRes.text();
        let resJson = {};
        try {
            resJson = resText ? JSON.parse(resText) : {};
        }
        catch {
            resJson = {};
        }
        if (resendRes.ok && resJson?.id) {
            return {
                ok: true,
                httpStatus: 200,
                resendEmailId: String(resJson.id),
                providerRaw: resJson,
            };
        }
        const providerMsg = String(resJson?.message || resJson?.error?.message || resText || `Resend returned HTTP ${resendRes.status}`).trim();
        let friendlyMsg = providerMsg;
        let errorCode = `RESEND_HTTP_${resendRes.status}`;
        if (resendRes.status === 401) {
            errorCode = "RESEND_UNAUTHORIZED";
            friendlyMsg = `Resend rejected RESEND_API_KEY (401 Unauthorized): ${providerMsg}. Verify the active secret value in Cloudflare.`;
        }
        else if (resendRes.status === 403) {
            errorCode = "RESEND_FORBIDDEN";
            if (/domain|verify/i.test(providerMsg)) {
                friendlyMsg = `Sender "${config.senderAddress}" is not verified in Resend: ${providerMsg}`;
            }
            else if (/testing|only send|restriction/i.test(providerMsg)) {
                friendlyMsg = `Resend account restriction: ${providerMsg}`;
            }
            else {
                friendlyMsg = `Resend denied permission (403): ${providerMsg}`;
            }
        }
        else if (resendRes.status === 422) {
            errorCode = "RESEND_VALIDATION_ERROR";
            friendlyMsg = `Resend validation error (422): ${providerMsg}`;
        }
        else if (resendRes.status === 429) {
            errorCode = "RESEND_RATE_LIMIT";
            friendlyMsg = `Resend API rate limit reached (429): ${providerMsg}`;
        }
        return {
            ok: false,
            httpStatus: resendRes.status >= 400 && resendRes.status < 500 ? resendRes.status : 502,
            resendEmailId: null,
            errorCode,
            errorMessage: friendlyMsg,
            providerRaw: resJson,
        };
    }
    catch (err) {
        const isAbort = err?.name === "AbortError";
        return {
            ok: false,
            httpStatus: 502,
            resendEmailId: null,
            errorCode: isAbort ? "RESEND_TIMEOUT" : "RESEND_NETWORK_ERROR",
            errorMessage: isAbort
                ? `Resend API request timed out after ${timeoutMs}ms.`
                : `Failed to reach Resend email service: ${err?.message || String(err)}`,
        };
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}
