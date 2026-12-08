import worker, {
  type Env,
  isWorkerHtmlRoute,
  renderWorkerSeoHtmlResponse,
} from "../worker";

export const onRequest = async (context: {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<any>) => void;
  passThroughOnException: () => void;
}): Promise<Response> => {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  // Let /api/* be handled directly by functions/api/[[path]].ts -> worker.fetch
  if (path.startsWith("/api/")) {
    return next();
  }

  // Only transform GET / HEAD requests for HTML routes or /uploads/* R2 fallbacks
  if (method !== "GET" && method !== "HEAD") {
    return next();
  }

  // For /uploads/*, try static Pages asset first; if missing or SPA HTML fallback, delegate to Worker R2 resolver
  if (path.startsWith("/uploads/")) {
    const res = await next();
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (res.ok && !ct.includes("text/html")) {
      return res;
    }
    return worker.fetch(request, env, {
      waitUntil: (promise: Promise<any>) => context.waitUntil(promise),
      passThroughOnException: () => context.passThroughOnException(),
    } as ExecutionContext);
  }

  // Serve dynamic Tonygists Smart Countdown embed widget via Worker
  if (path === "/countdown-widget.js" && (method === "GET" || method === "HEAD")) {
    return worker.fetch(request, env, {
      waitUntil: (promise: Promise<any>) => context.waitUntil(promise),
      passThroughOnException: () => context.passThroughOnException(),
    } as ExecutionContext);
  }

  // Pass static files (/assets/*, *.js, *.css, *.png, *.jpg, etc.) straight through
  if (!isWorkerHtmlRoute(path, request)) {
    return next();
  }

  // Fetch the built dist/index.html (or SPA response) from Cloudflare Pages static layer
  const assetResponse = await next();
  const contentType = (assetResponse.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("text/html")) {
    return assetResponse;
  }

  try {
    const rawHtml = await assetResponse.text();
    return await renderWorkerSeoHtmlResponse(request, env, rawHtml, "cloudflare-pages-ssr");
  } catch (err) {
    console.warn("[Pages Middleware SEO Fallback]:", err);
    return assetResponse;
  }
};
