import { fetch, Agent } from 'undici';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { sleep } from '../util.js';
import { assertAllowedUrl, guardedLookup, parseCompanyUrl } from './urlGuard.js';
import { parseRobots, isAllowed } from './robots.js';

const UA = 'PrepKitBot/1.0 (+interview-prep research; respects robots.txt)';
const agent = new Agent({ connect: { lookup: guardedLookup } });
const HTML_TYPES = ['text/html', 'application/xhtml+xml', 'text/plain'];

export class FetchError extends AppError {
  constructor(code, message, { retryable = false, status } = {}) {
    super(code, message, { status: 502 });
    this.retryable = retryable; this.httpStatus = status;
  }
}

async function readCapped(res, maxBytes) {
  const chunks = []; let size = 0; let truncated = false;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) { chunks.push(chunk.subarray(0, chunk.length - (size - maxBytes))); truncated = true; break; }
    chunks.push(chunk);
  }
  return { text: new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks)), truncated };
}

/**
 * Polite, SSRF-aware fetcher: per-host throttle, robots.txt, redirect re-validation, content-type allow-list,
 * size cap (truncate), retry with exponential backoff on 429/5xx/network errors. 4xx (except 429) never retries.
 */
export function createFetcher(opts = {}) {
  const o = {
    timeoutMs: opts.timeoutMs ?? config.retrieval.timeoutMs,
    minDelayMs: opts.minDelayMs ?? config.retrieval.minDelayMs,
    maxBytes: opts.maxBytes ?? config.retrieval.maxBytes,
    retries: opts.retries ?? 2,
    backoffMs: opts.backoffMs ?? 600,
    sleep: opts.sleep ?? sleep,
  };
  const nextSlot = new Map(); const robotsCache = new Map();

  async function throttle(host, extraDelay = 0) {
    const gap = Math.max(o.minDelayMs, extraDelay);
    const now = Date.now(); const at = Math.max(now, nextSlot.get(host) || 0);
    nextSlot.set(host, at + gap);
    if (at > now) await o.sleep(at - now);
  }

  async function single(urlStr, { accept = HTML_TYPES } = {}) {
    let url = parseCompanyUrl(urlStr);
    for (let hop = 0; hop <= 4; hop++) {
      try { assertAllowedUrl(url); } catch (e) { throw new FetchError('BLOCKED_URL', e.message); }
      const cd = robotsCache.get(url.origin)?.crawlDelay;
      await throttle(url.host, cd ? Math.min(cd, 5) * 1000 : 0);
      let res;
      try {
        res = await fetch(url, {
          redirect: 'manual', dispatcher: agent, signal: AbortSignal.timeout(o.timeoutMs),
          headers: { 'user-agent': UA, accept: accept.join(', ') + ';q=0.9,*/*;q=0.1' },
        });
      } catch (err) {
        const app = err instanceof AppError ? err : err?.cause instanceof AppError ? err.cause : null;
        if (app) throw new FetchError(app.code, app.message);
        const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
        throw new FetchError(timeout ? 'TIMEOUT' : 'NETWORK', timeout ? `Timed out after ${o.timeoutMs}ms` : `Network error: ${err?.cause?.code || err.message}`, { retryable: true });
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location'); await res.body?.cancel?.().catch(() => {});
        if (!loc) throw new FetchError('HTTP_ERROR', 'Redirect without Location', { status: res.status });
        url = new URL(loc, url); continue;
      }
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after')); await res.body?.cancel?.().catch(() => {});
        const e = new FetchError(`HTTP_${res.status}`, `Server responded ${res.status}`, { retryable: true, status: res.status });
        e.retryAfterMs = Number.isFinite(ra) ? Math.min(ra, 10) * 1000 : undefined; throw e;
      }
      if (res.status >= 400) { await res.body?.cancel?.().catch(() => {}); throw new FetchError(`HTTP_${res.status}`, `Server responded ${res.status}`, { status: res.status }); }
      const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!accept.includes(ct)) {
        await res.body?.cancel?.().catch(() => {});
        throw new FetchError('CONTENT_TYPE', `Unsupported content type "${ct || 'unknown'}"`);
      }
      const { text, truncated } = await readCapped(res, o.maxBytes);
      return { url: url.href, status: res.status, contentType: ct, body: text, truncated };
    }
    throw new FetchError('TOO_MANY_REDIRECTS', 'Too many redirects');
  }

  async function withRetry(fn) {
    let attempt = 0;
    for (;;) {
      try { return await fn(); } catch (err) {
        if (!(err instanceof FetchError) || !err.retryable || attempt >= o.retries) {
          if (err instanceof FetchError && err.retryable) err.message += ` (after ${attempt + 1} attempts)`;
          throw err;
        }
        await o.sleep(err.retryAfterMs ?? o.backoffMs * 2 ** attempt + Math.random() * 150); attempt++;
      }
    }
  }

  async function robotsFor(url) {
    if (robotsCache.has(url.origin)) return robotsCache.get(url.origin);
    let parsed;
    try {
      const r = await withRetry(() => single(`${url.origin}/robots.txt`, { accept: ['text/plain', 'text/html'] }));
      parsed = parseRobots(r.body);
    } catch (err) {
      // RFC 9309: 4xx => no restrictions; unreachable/5xx => treat as disallow-all.
      parsed = err.httpStatus && err.httpStatus < 500 ? { rules: [], crawlDelay: null } : { rules: [{ allow: false, path: '/' }], crawlDelay: null, unreachable: true };
    }
    robotsCache.set(url.origin, parsed); return parsed;
  }

  return {
    /** Fetch an HTML/text page, honouring robots.txt. */
    async fetchPage(urlStr) {
      const url = parseCompanyUrl(urlStr);
      try { assertAllowedUrl(url); } catch (e) { throw new FetchError('BLOCKED_URL', e.message); }
      const robots = await robotsFor(url);
      if (!isAllowed(robots, url.pathname + url.search)) {
        throw new FetchError('ROBOTS_DISALLOWED', robots.unreachable ? 'robots.txt unreachable; treated as disallow-all' : 'Disallowed by robots.txt');
      }
      return withRetry(() => single(url.href));
    },
    /** Fetch a documented public API (JSON). No robots check: this is an API, not a crawl. */
    async fetchApi(urlStr, accept = ['application/json']) {
      return withRetry(() => single(urlStr, { accept }));
    },
    /** Best-effort sitemap fetch (respects robots). */
    async fetchSitemap(origin) {
      const url = new URL('/sitemap.xml', origin);
      const robots = await robotsFor(url);
      if (!isAllowed(robots, url.pathname)) throw new FetchError('ROBOTS_DISALLOWED', 'Sitemap disallowed');
      return withRetry(() => single(url.href, { accept: ['application/xml', 'text/xml', 'text/plain'] }));
    },
  };
}
