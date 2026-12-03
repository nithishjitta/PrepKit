import { clip } from '../util.js';

const MINUTES = { 1: 8, 2: 12, 3: 18 };
export const questionMinutes = (q) => MINUTES[q.difficulty] ?? 12;

/** Higher = study earlier. Must-have requirements dominate; then difficulty; system-design gets a small bump. */
export function priorityScore(q, reqById) {
  const best = Math.max(0, ...(q.requirement_ids || []).map((id) => (reqById.get(id)?.priority === 'must' ? 3 : reqById.get(id) ? 1 : 0)));
  return best * 10 + (q.difficulty || 2) * 3 + (q.category === 'system-design' ? 2 : 0);
}

const dayFocus = (qs, reqById, prefix = '') => {
  const first = reqById.get(qs[0]?.requirement_ids?.[0]);
  const cats = [...new Set(qs.map((q) => q.category))];
  const lead = first ? clip(first.text, 56) : 'General preparation';
  const extra = new Set(qs.flatMap((q) => q.requirement_ids)).size - 1;
  return `${prefix}${lead}${extra > 0 ? ` +${extra} more` : ''} (${cats.join(', ')})`;
};

/**
 * Deterministic schedule: exactly `daysAvailable` days; every question appears at least once (so every covered
 * must-have appears); hardest/highest-priority material first; the final day (when ≥2 days) is review-only so
 * nothing new lands the night before; spare days (e.g. 60 days, 20 questions) become spaced review days.
 * Minutes are integers derived from per-difficulty time.
 */
export function allocateSchedule({ questions, requirements, daysAvailable }) {
  const days = Math.max(1, Math.floor(daysAvailable));
  const reqById = new Map(requirements.map((r) => [r.id, r]));
  const sorted = [...questions].sort((a, b) => priorityScore(b, reqById) - priorityScore(a, reqById) || (Number(a.id.slice(1)) || 0) - (Number(b.id.slice(1)) || 0));
  const out = [];

  if (!sorted.length) {
    for (let d = 1; d <= days; d++) out.push({ day: d, focus: 'No questions generated — the job description gave too little to build a plan.', question_ids: [], minutes: 0 });
    return { days_available: days, days: out };
  }

  const reviewReserved = days >= 2 ? 1 : 0;
  const newDays = Math.max(1, Math.min(days - reviewReserved, sorted.length));
  let i = 0; let remainingMin = sorted.reduce((s, q) => s + questionMinutes(q), 0);
  for (let d = 0; d < newDays; d++) {
    const daysLeft = newDays - d; const target = remainingMin / daysLeft; const picked = []; let m = 0;
    while (i < sorted.length) {
      const q = sorted[i]; const left = sorted.length - i;
      if (daysLeft === 1) { picked.push(q); m += questionMinutes(q); i++; continue; }
      if (picked.length > 0 && (m + questionMinutes(q) / 2 > target || left <= daysLeft - 1)) break;
      picked.push(q); m += questionMinutes(q); i++;
    }
    remainingMin -= m;
    out.push({ day: d + 1, focus: dayFocus(picked, reqById), question_ids: picked.map((q) => q.id), minutes: Math.round(m) });
  }

  const reviewCount = days - newDays;
  if (reviewCount > 0) {
    const window = Math.max(3, Math.ceil(sorted.length / reviewCount));
    for (let r = 0; r < reviewCount; r++) {
      const isFinal = r === reviewCount - 1;
      const start = (r * window) % sorted.length;
      const picked = isFinal ? sorted.filter((q) => priorityScore(q, reqById) >= 30).slice(0, Math.max(window, 5)) : Array.from({ length: Math.min(window, sorted.length) }, (_, k) => sorted[(start + k) % sorted.length]);
      const final = picked.length ? picked : sorted.slice(0, window);
      out.push({ day: newDays + r + 1, focus: dayFocus(final, reqById, isFinal ? 'Final review: ' : 'Spaced review: '), question_ids: [...new Set(final.map((q) => q.id))], minutes: Math.max(10, Math.round(final.reduce((s, q) => s + questionMinutes(q), 0) * 0.6)) });
    }
  }
  return { days_available: days, days: out };
}

/** Check the invariants the brief demands of a schedule. Returns a list of violations. */
export function scheduleViolations({ schedule, questions, requirements, daysRequested }) {
  const v = []; const qids = new Set(questions.map((q) => q.id));
  if (schedule.days.length !== daysRequested || schedule.days_available !== daysRequested) v.push(`schedule has ${schedule.days.length} days, expected ${daysRequested}`);
  schedule.days.forEach((d, idx) => {
    if (d.day !== idx + 1) v.push(`day numbering broken at index ${idx}`);
    if (!Number.isInteger(d.minutes) || d.minutes < 0) v.push(`day ${d.day} minutes not an integer`);
    for (const id of d.question_ids) if (!qids.has(id)) v.push(`day ${d.day} references unknown question ${id}`);
  });
  const scheduled = new Set(schedule.days.flatMap((d) => d.question_ids));
  for (const r of requirements.filter((r) => r.priority === 'must')) {
    const qs = questions.filter((q) => q.requirement_ids.includes(r.id));
    if (qs.length && !qs.some((q) => scheduled.has(q.id))) v.push(`must-have ${r.id} is not scheduled`);
  }
  return v;
}
