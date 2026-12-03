export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const normalizeText = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s+#.]/gu, ' ').replace(/\s+/g, ' ').trim();
export const tokens = (s) => normalizeText(s).split(' ').filter((t) => t.length > 1);
export const clip = (s, n) => (String(s ?? '').length > n ? String(s).slice(0, n - 1).trimEnd() + '…' : String(s ?? ''));
export const wordCount = (s) => (String(s ?? '').trim().match(/\S+/g) || []).length;
export const uniq = (arr) => [...new Set(arr)];
export function jaccard(a, b) {
  const A = new Set(tokens(a)); const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}
/** Cheap token estimate used for rate budgeting (≈4 chars/token). */
export const estimateTokens = (s) => Math.ceil(String(s ?? '').length / 4);
