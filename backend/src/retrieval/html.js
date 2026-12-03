import * as cheerio from 'cheerio';
import { clip } from '../util.js';

const INJECTION = /(ignore|disregard|forget)\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions|prompts?|rules)|system\s+prompt|you\s+are\s+now\s+(a|an|the)\b|(reveal|print|output)\s+(your|the)\s+(instructions|prompt)|new\s+instructions\s*:/i;

/** Neutralise instruction-like SENTENCES (not whole paragraphs, which would also delete legitimate neighbours). Content stays data; matches are dropped and counted. */
export function stripInjection(text) {
  let removed = 0;
  const lines = String(text).split('\n').map((line) => {
    const sentences = line.split(/(?<=[.!?])\s+/);
    const kept = sentences.filter((s) => (INJECTION.test(s) ? (removed++, false) : true));
    return kept.join(' ');
  });
  return { text: lines.filter((l, i) => l.trim() || !String(text).split('\n')[i]?.trim()).join('\n'), removed };
}

/** Parse HTML into readable text + absolute links. Relative links resolve against `baseUrl` (works for any host). */
export function extractPage(html, baseUrl, { maxChars = 12000 } = {}) {
  const $ = cheerio.load(html);
  const links = [];
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) return;
    try {
      const u = new URL(href, baseUrl);
      if (!/^https?:$/.test(u.protocol)) return;
      u.hash = '';
      links.push({ url: u.href, text: $(el).text().replace(/\s+/g, ' ').trim().slice(0, 120) });
    } catch { /* ignore malformed */ }
  });
  $('script,style,noscript,svg,iframe,form,template,nav,footer').remove();
  const root = $('main').length ? $('main') : $('article').length ? $('article') : $('body');
  const blocks = [];
  root.find('h1,h2,h3,h4,p,li,td,th,blockquote,pre').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t) blocks.push(/^h[1-4]$/i.test(el.tagName) ? `\n## ${t}` : t);
  });
  const text = blocks.length ? blocks.join('\n') : root.text().replace(/\s+/g, ' ').trim();
  const { text: safe, removed } = stripInjection(text);
  return {
    title: clip($('title').first().text().replace(/\s+/g, ' ').trim(), 160),
    text: clip(safe.trim(), maxChars),
    links,
    injectionLinesRemoved: removed,
  };
}
