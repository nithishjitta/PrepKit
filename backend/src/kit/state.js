/**
 * Generated / edited / pinned state (the hard part of the builder).
 *
 * Every question and flashcard carries three facts:
 *   origin:  'generated' | 'fallback' | 'user'   — who created it
 *   edited:  boolean                              — a human changed its content
 *   pinned:  boolean                              — a human said "keep this" (or moved it across categories)
 * An item is PROTECTED when origin==='user' || edited || pinned. Regeneration may only replace unprotected
 * items; protected ones are never deleted, rewritten or re-ordered relative to each other.
 * Ids come from monotonic counters, so they are never reused: schedule entries, coverage and practice history
 * pointing at a protected item stay valid, and nothing can silently point at a different item after a regenerate.
 */
export const isProtected = (item) => item.origin === 'user' || item.edited === true || item.pinned === true;

/**
 * Merge freshly generated questions/flashcards for ONE category into the CURRENT kit.
 * Called under a compare-and-swap loop against the latest persisted kit — not against the snapshot the
 * generation started from — so edits made while the model was thinking are honoured too.
 */
export function mergeCategory(kit, category, generated) {
  const removedIds = new Set();
  kit.questions = kit.questions.filter((q) => {
    const drop = q.category === category && !isProtected(q);
    if (drop) removedIds.add(q.id);
    return !drop;
  });
  // flashcards that belonged to a removed question go with it, unless the user touched them
  kit.flashcards = kit.flashcards.filter((f) => !(f.question_id && removedIds.has(f.question_id) && !isProtected(f)));
  // keep protected flashcards that pointed at a removed question valid: they simply lose the link
  kit.flashcards.forEach((f) => { if (f.question_id && removedIds.has(f.question_id)) f.question_id = null; });

  // new items go at the end of THEIR category's block (gap-fill may add items to other categories too)
  const cats = [...new Set(generated.questions.map((q) => q.category))];
  for (const cat of cats) {
    let lastIdx = -1; kit.questions.forEach((q, i) => { if (q.category === cat) lastIdx = i; });
    const at = lastIdx >= 0 ? lastIdx + 1 : kit.questions.length;
    kit.questions.splice(at, 0, ...generated.questions.filter((q) => q.category === cat));
  }
  kit.flashcards.push(...generated.flashcards);
  return { removed: [...removedIds], added: generated.questions.map((q) => q.id) };
}

/** Same idea for the company brief: a human-edited brief is only replaced with explicit consent (`force`). */
export function canReplaceBrief(kit) { return !kit.company_brief?.edited; }
export function canReplaceSchedule(kit) { return !kit.schedule?.edited; }
