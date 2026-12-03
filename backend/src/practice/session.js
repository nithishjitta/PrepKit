/**
 * Practice engine: SM-2-lite spaced repetition.
 * Why SM-2-lite instead of a plain confidence sort: a sort only reorders *one* session; spaced intervals
 * decide what is worth showing at all days later, which matters when the prep window is 5–60 days.
 * Confidence 1–5 maps to SM-2 quality; <3 resets the card so it comes straight back.
 */
const DAY = 86_400_000;
export const CONFIDENCE_LABELS = { 1: 'Blank', 2: 'Shaky', 3: 'OK', 4: 'Good', 5: 'Nailed it' };

export function recordReview(practice = {}, cardId, confidence, now = new Date()) {
  const c = Math.min(5, Math.max(1, Math.round(Number(confidence))));
  const prev = practice[cardId] || { reps: 0, ease: 2.5, interval: 0, seen: 0 };
  let { reps, ease, interval } = prev;
  if (c < 3) { reps = 0; interval = 0; ease = Math.max(1.3, ease - 0.2); }
  else {
    reps += 1; interval = reps === 1 ? 1 : reps === 2 ? (c === 5 ? 4 : 3) : Math.max(1, Math.round(interval * ease));
    ease = Math.max(1.3, ease + (0.1 - (5 - c) * (0.08 + (5 - c) * 0.02)));
  }
  return { ...practice, [cardId]: { reps, ease: Math.round(ease * 100) / 100, interval, confidence: c, seen: prev.seen + 1, last: now.toISOString(), due: new Date(now.getTime() + interval * DAY).toISOString() } };
}

/**
 * Next session order: (1) due cards, least confident first (ties: most overdue); (2) never-seen cards in kit order;
 * (3) cards not yet due, soonest first. Cards whose source was deleted are simply absent from `cards`.
 */
export function orderSession(cards, practice = {}, now = new Date()) {
  const t = now.getTime(); const due = []; const fresh = []; const later = [];
  for (const card of cards) {
    const p = practice[card.id];
    if (!p) fresh.push(card); else if (new Date(p.due).getTime() <= t) due.push({ card, p }); else later.push({ card, p });
  }
  due.sort((a, b) => a.p.confidence - b.p.confidence || new Date(a.p.due) - new Date(b.p.due));
  later.sort((a, b) => new Date(a.p.due) - new Date(b.p.due));
  return [...due.map((x) => x.card), ...fresh, ...later.map((x) => x.card)];
}

export function practiceStats(cards, practice = {}, now = new Date()) {
  const seen = cards.filter((c) => practice[c.id]);
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  seen.forEach((c) => { dist[practice[c.id].confidence]++; });
  const dueNow = cards.filter((c) => !practice[c.id] || new Date(practice[c.id].due) <= now).length;
  return { total: cards.length, covered: seen.length, uncovered: cards.length - seen.length, due_now: dueNow, by_confidence: dist };
}

/**
 * Weak-spot radar (the creative feature): rolls card confidence up to the *job requirements* via requirement_ids,
 * so the user sees which parts of the posting they are weakest at — not just which cards they missed.
 * Unseen requirements are reported separately; must-haves rank above nice-to-haves at equal weakness.
 */
export function weakSpots(kit, practice = {}) {
  return kit.role.requirements.map((r) => {
    const cards = kit.flashcards.filter((f) => f.requirement_ids.includes(r.id));
    const seen = cards.filter((c) => practice[c.id]);
    const avg = seen.length ? seen.reduce((s, c) => s + practice[c.id].confidence, 0) / seen.length : null;
    return { requirement_id: r.id, text: r.text, priority: r.priority, cards: cards.length, practised: seen.length, avg_confidence: avg === null ? null : Math.round(avg * 10) / 10 };
  }).sort((a, b) => {
    const aw = a.avg_confidence ?? 99; const bw = b.avg_confidence ?? 99;
    if (a.practised === 0 && b.practised !== 0) return 1; if (b.practised === 0 && a.practised !== 0) return -1;
    return aw - bw || (a.priority === 'must' ? -1 : 1) - (b.priority === 'must' ? -1 : 1);
  });
}
