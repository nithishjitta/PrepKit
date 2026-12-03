import { checkCoverage } from '../kit/coverage.js';
import { generateForCategory, fallbackQuestion, CATEGORY_FOR_KIND } from './questions.js';

/**
 * The second pass. After a draft exists, CODE compares requirements to questions; every gap is sent back to the
 * model (grouped by category, one call each, 1 question per gap). Stop when covered or after `maxGapPasses`
 * (default 2: a requirement the model skipped twice is unlikely to appear on a third identical ask — we spend no more
 * tokens and switch to a clearly-labelled code-written template, so a must-have never ships uncovered).
 * `restrictIds` limits attention to certain requirements (used when regenerating one section so we never
 * resurrect questions the user deliberately deleted elsewhere).
 */
export async function ensureCoverage({ llm, kit, hiring, briefSummary, restrictIds = null, maxGapPasses = 2, onProgress = () => {} }) {
  const scope = (reqs) => (restrictIds ? reqs.filter((r) => restrictIds.has(r.id)) : reqs);
  const history = []; let passes = 0; const errors = []; const fallbackIds = [];
  const check = () => { passes++; const c = checkCoverage(scope(kit.role.requirements), kit.questions); history.push({ pass: passes, uncovered: c.uncovered_requirement_ids }); return c; };

  let cov = check();
  for (let gapPass = 1; gapPass <= maxGapPasses && cov.uncovered.length; gapPass++) {
    onProgress(`Second pass ${gapPass}: ${cov.uncovered.length} requirement(s) had no question — generating them`, cov.uncovered_requirement_ids);
    const groups = new Map();
    for (const r of cov.uncovered) { const cat = CATEGORY_FOR_KIND[r.kind] || 'technical'; groups.set(cat, [...(groups.get(cat) || []), r]); }
    for (const [category, reqs] of groups) {
      const gen = await generateForCategory({ llm, kit, category, requirements: reqs, hiring, briefSummary, mode: 'gap', perReq: 1 });
      kit.questions.push(...gen.questions); kit.flashcards.push(...gen.flashcards); errors.push(...gen.errors);
    }
    cov = check();
  }
  for (const r of cov.uncovered) {
    const { question, flashcard } = fallbackQuestion(kit, r);
    kit.questions.push(question); kit.flashcards.push(flashcard); fallbackIds.push(r.id);
  }
  if (fallbackIds.length) cov = check();

  const whole = checkCoverage(kit.role.requirements, kit.questions);
  kit.coverage = { uncovered_requirement_ids: whole.uncovered_requirement_ids, passes: (restrictIds ? (kit.coverage?.passes || 0) : 0) + passes, history: [...(restrictIds ? kit.coverage?.history || [] : []), ...history], fallback_requirement_ids: fallbackIds };
  return { errors, fallbackIds };
}
