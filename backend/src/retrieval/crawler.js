import net from 'node:net';
import { config } from '../config.js';
import { extractPage } from './html.js';
import { parseCompanyUrl } from './urlGuard.js';

const HIRING_STRONG = ['interview', 'hiring-process', 'how-we-hire', 'how we hire', 'hiring process', 'recruit', 'candidate', 'our-process', 'our process'];
const HIRING_MED = ['career', 'jobs', 'join', 'work-with-us', 'work with us', 'work-at', 'talent', 'open-roles', 'openings', 'handbook', 'hiring'];
const CULTURE = ['engineering', 'culture', 'values', 'people', 'life-at', 'life at', 'team'];
const ABOUT = ['about', 'who-we-are', 'who we are', 'what-we-do', 'what we do', 'mission', 'company', 'product', 'platform', 'solutions'];
const NEGATIVE = ['login', 'log-in', 'signin', 'sign-in', 'signup', 'sign-up', 'privacy', 'terms', 'cookie', 'cart', 'legal', 'unsubscribe', 'pricing', 'contact', 'press', 'status', 'docs/api'];
const BAD_EXT = /\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mp3|css|js|json|xml|ico|dmg|exe)$/i;

const count = (hay, needles) => needles.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);

/** Score a link as hiring-/about-relevant from URL path + anchor text. Pure; no hard-coded paths. */
export function scoreLink({ url, text = '' }) {
  let u; try { u = new URL(url); } catch { return { score: -99, kind: 'other' }; }
  if (BAD_EXT.test(u.pathname)) return { score: -99, kind: 'other' };
  const hay = `${decodeURIComponent(u.pathname).toLowerCase()} ${text.toLowerCase()}`;
  const hiring = count(hay, HIRING_STRONG) * 10 + count(hay, HIRING_MED) * 6 + count(hay, CULTURE) * 2;
  const about = count(hay, ABOUT) * 6;
  const neg = count(hay, NEGATIVE) * 8;
  const depth = u.pathname.split('/').filter(Boolean).length;
  const score = Math.max(hiring, about) + Math.min(hiring, about) * 0.2 - neg - (depth > 4 ? 3 : 0) - (u.search ? 2 : 0);
  return { score, kind: hiring >= about && hiring > 0 ? 'hiring' : about > 0 ? 'about' : 'other' };
}

const registrable = (host) => host.split('.').slice(-2).join('.');
function sameSite(a, b) {
  if (a.host === b.host) return true;
  if (net.isIP(a.hostname) || a.hostname === 'localhost') return false;
  return registrable(a.hostname) === registrable(b.hostname);
}
const isLocalLike = (u) => net.isIP(u.hostname) || u.hostname === 'localhost' || u.hostname.endsWith('.localhost');

/** Does fetched content actually describe how the company hires? (content check, not URL guessing) */
export function hiringSignal(text) {
  const hits = (String(text).match(/interview|hiring process|take-home|take home|onsite|on-site|phone screen|recruiter|offer stage|coding (round|challenge)|system design|our process/gi) || []).length;
  return hits;
}

/**
 * Crawl a company site: fetch the start page, collect links (+ sitemap), rank them, fetch the best about/hiring
 * pages, then follow links found on hiring pages (depth 2) that look interview-specific.
 * Individual failures are recorded in `skipped`; they never abort the crawl.
 */
export async function crawlCompany({ companyUrl, fetcher, maxPages = config.retrieval.maxPages, onEvent = () => {} }) {
  const result = { pages: [], skipped: [], reachable: false, hiringFound: false };
  let start;
  try { start = parseCompanyUrl(companyUrl); } catch (e) {
    result.skipped.push({ url: String(companyUrl ?? ''), code: e.code, reason: e.message }); return result;
  }
  const seen = new Set(); const fetchedUrls = new Set();
  const localScope = isLocalLike(start) && start.pathname !== '/' ? start.pathname.replace(/[^/]*$/, '') : null;
  const inScope = (u) => sameSite(start, u) && (!localScope || u.pathname.startsWith(localScope));

  async function load(url, kindHint) {
    const key = url.replace(/\/$/, '');
    if (fetchedUrls.has(key)) return null; fetchedUrls.add(key);
    try {
      const r = await fetcher.fetchPage(url);
      if (!/html|text\/plain/.test(r.contentType)) throw Object.assign(new Error('not html'), { code: 'CONTENT_TYPE' });
      const page = extractPage(r.body, r.url);
      const signal = hiringSignal(page.text);
      const entry = { url: r.url, title: page.title, text: page.text, kind: signal >= 2 ? 'hiring' : kindHint, hiringSignal: signal, injectionLinesRemoved: page.injectionLinesRemoved, truncated: r.truncated };
      result.pages.push(entry); onEvent({ type: 'fetched', url: r.url, kind: entry.kind });
      return { entry, links: page.links };
    } catch (err) {
      result.skipped.push({ url, code: err.code || 'ERROR', reason: err.message }); onEvent({ type: 'skipped', url, code: err.code, reason: err.message });
      return null;
    }
  }

  const home = await load(start.href, 'about');
  if (!home) return result;
  result.reachable = true;

  const candidates = new Map();
  const consider = (link, bonus = 0) => {
    let u; try { u = new URL(link.url); } catch { return; }
    if (!inScope(u)) return;
    const key = u.href.replace(/\/$/, '');
    if (fetchedUrls.has(key) || key === start.href.replace(/\/$/, '')) return;
    const s = scoreLink(link); const score = s.score + bonus;
    const prev = candidates.get(key);
    if (!prev || prev.score < score) candidates.set(key, { url: u.href, score, kind: s.kind });
  };
  home.links.forEach((l) => consider(l));

  try { // sitemap helps when navigation is JS-rendered or buries the page
    const sm = await fetcher.fetchSitemap(start.origin);
    for (const m of sm.body.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) consider({ url: m[1], text: '' }, -1);
    onEvent({ type: 'sitemap', ok: true });
  } catch { /* optional */ }

  const budget = Math.max(0, maxPages - 1);
  const ranked = () => [...candidates.values()].filter((c) => c.score >= 6).sort((a, b) => b.score - a.score);
  const hiringFirst = ranked().filter((c) => c.kind === 'hiring').slice(0, 3);
  const aboutPick = ranked().filter((c) => c.kind === 'about').slice(0, 2);
  const queue = [...hiringFirst, ...aboutPick].slice(0, budget);

  for (const c of queue) {
    if (result.pages.length >= maxPages) break;
    const got = await load(c.url, c.kind);
    // depth 2: from a hiring-ish page, follow links that look interview-specific
    if (got && (got.entry.kind === 'hiring' || c.kind === 'hiring')) {
      got.links.forEach((l) => consider(l, 2));
    }
  }
  for (const c of ranked().filter((c) => c.kind === 'hiring' && c.score >= 10)) {
    if (result.pages.length >= maxPages) break;
    if (fetchedUrls.has(c.url.replace(/\/$/, ''))) continue;
    await load(c.url, 'hiring');
  }
  result.hiringFound = result.pages.some((p) => p.hiringSignal >= 2);
  return result;
}
