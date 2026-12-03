/** Monotonic per-kit counters: ids are never reused, even after deletes/regeneration, so references stay stable. */
export function nextId(kit, prefix) {
  kit.counters ??= { q: 0, f: 0, r: 0 };
  const key = prefix; kit.counters[key] = (kit.counters[key] || 0) + 1;
  return `${prefix}${kit.counters[key]}`;
}
export function syncCounters(kit) {
  kit.counters ??= { q: 0, f: 0, r: 0 };
  const max = (items, p) => Math.max(0, ...items.map((i) => Number(String(i.id).replace(p, '')) || 0));
  kit.counters.q = Math.max(kit.counters.q || 0, max(kit.questions || [], 'q'));
  kit.counters.f = Math.max(kit.counters.f || 0, max(kit.flashcards || [], 'f'));
  kit.counters.r = Math.max(kit.counters.r || 0, max(kit.role?.requirements || [], 'r'));
}
