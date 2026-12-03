import { clip } from '../util.js';

const RELEVANT = /interview|take-home|take home|onsite|on-site|hiring process|coding (round|challenge)|system design|phone screen|recruiter/i;
const stripTags = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/&(quot|#x27|#39|amp|lt|gt);/g, (m) => ({ '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>' }[m])).replace(/\s+/g, ' ').trim();

/**
 * Public discussion of how a company interviews. Source: Hacker News via the free Algolia search API
 * (documented public API, no key). Reddit/Glassdoor/Blind block automated access and forbid scraping in their
 * terms, so they are deliberately not used. Anything found is anecdotal and is labelled as such downstream.
 */
export async function findDiscussion({ companyName, fetcher }) {
  const name = String(companyName || '').trim();
  if (name.length < 2) return { found: false, items: [], reason: 'No company name to search for.' };
  const q = encodeURIComponent(`${name} interview`);
  try {
    const r = await fetcher.fetchApi(`https://hn.algolia.com/api/v1/search?query=${q}&tags=comment&hitsPerPage=30`);
    const data = JSON.parse(r.body);
    const nameRe = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const items = (data.hits || [])
      .map((h) => ({ url: `https://news.ycombinator.com/item?id=${h.objectID}`, text: stripTags(h.comment_text || ''), source: 'hacker-news' }))
      .filter((h) => nameRe.test(h.text) && RELEVANT.test(h.text))
      .slice(0, 5).map((h) => ({ ...h, text: clip(h.text, 500) }));
    return items.length ? { found: true, items, reason: null } : { found: false, items: [], reason: `No relevant public discussion of "${name}" interviews found on Hacker News.` };
  } catch (err) {
    return { found: false, items: [], reason: `Discussion search failed: ${err.message}` };
  }
}
