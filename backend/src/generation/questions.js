import { z } from 'zod';
import { questionsPrompt } from '../llm/prompts.js';
import { nextId } from '../kit/ids.js';
import { clip, jaccard } from '../util.js';

const Out = z.object({ questions: z.array(z.any()).default([]) });
export const CATEGORIES = ['technical', 'behavioural', 'system-design', 'company-fit'];
const ARCH = /architect|scalab|distributed|system design|microservice|high[- ]availability|infrastructure|throughput|latency|data pipeline/i;
const SENIOR = /senior|staff|principal|lead|architect/i;

/**
 * Decide which question categories to generate and which requirements each covers. Deterministic and
 * driven by what was found: requirement kind, seniority, and the company's published hiring process.
 * (A 5-years-of-React requirement and a mentoring requirement land in different categories => separate LLM calls.)
 */
export function planCategories({ requirements, role, hiring, hasCompanyInfo }) {
  const by = (fn) => requirements.filter(fn);
  const technical = by((r) => r.kind === 'technical' || r.kind === 'domain');
  const behavioural = by((r) => r.kind === 'behavioural');
  const plan = [];
  if (technical.length) plan.push({ category: 'technical', requirements: technical });
  if (behavioural.length) plan.push({ category: 'behavioural', requirements: behavioural });

  const archReqs = technical.filter((r) => ARCH.test(r.text));
  const wantsDesign = hiring?.stages?.some((s) => s.type === 'system-design') || archReqs.length > 0 || (SENIOR.test(role.seniority + ' ' + role.title) && technical.some((r) => r.priority === 'must'));
  if (wantsDesign && technical.length) {
    const target = archReqs.length ? archReqs : technical.filter((r) => r.priority === 'must').slice(0, 3);
    plan.push({ category: 'system-design', requirements: target.length ? target : technical.slice(0, 2) });
  }
  if ((hasCompanyInfo || hiring?.found) && requirements.length) {
    const anchor = behavioural.length ? behavioural.slice(0, 3) : requirements.filter((r) => r.priority === 'must').slice(0, 2);
    plan.push({ category: 'company-fit', requirements: anchor.length ? anchor : requirements.slice(0, 1) });
  }
  return plan;
}

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Turn raw model items into validated kit items. Unknown requirement ids are dropped; a question must cover ≥1 real requirement. */
export function normalizeQuestions(raw, { kit, category, validIds, fallbackIds, origin = 'generated' }) {
  const questions = []; const flashcards = [];
  for (const item of raw) {
    const prompt = clip(String(item?.prompt ?? '').trim(), 600);
    if (prompt.length < 8) continue;
    let ids = (Array.isArray(item.requirement_ids) ? item.requirement_ids : []).map(String).filter((id) => validIds.has(id));
    if (!ids.length) ids = fallbackIds.slice(0, 1);
    if (!ids.length) continue;
    const dup = [...kit.questions, ...questions].some((q) => q.category === category && jaccard(q.prompt, prompt) >= 0.85);
    if (dup) continue;
    const difficulty = Math.min(3, Math.max(1, Math.round(Number(item.difficulty)) || 2));
    const q = { id: nextId(kit, 'q'), requirement_ids: [...new Set(ids)], category, prompt, answer_outline: clip(String(item.answer_outline ?? ''), 900), difficulty, origin, edited: false, pinned: false };
    questions.push(q);
    const fc = item.flashcard;
    if (fc && String(fc.front ?? '').trim() && String(fc.back ?? '').trim()) {
      flashcards.push({ id: nextId(kit, 'f'), front: clip(String(fc.front), 300), back: clip(String(fc.back), 600), requirement_ids: q.requirement_ids, question_id: q.id, origin, edited: false, pinned: false });
    }
  }
  return { questions, flashcards };
}

/** One LLM call per (category × requirement chunk). Returns new items; does not mutate kit lists (only counters). */
export async function generateForCategory({ llm, kit, category, requirements, hiring, briefSummary, mode = 'first', perReq = 2 }) {
  const validIds = new Set(kit.role.requirements.map((r) => r.id));
  const out = { questions: [], flashcards: [], errors: [] };
  for (const batch of chunk(requirements, 6)) {
    const prompt = questionsPrompt({ category, requirements: batch, role: kit.role, hiring, briefSummary, perReq, existing: [...kit.questions, ...out.questions].filter((q) => q.category === category).map((q) => q.prompt) });
    try {
      const raw = await llm.json({ task: 'questions', ...prompt, schema: Out, maxTokens: 2600, input: { category, requirements: batch, hiring, mode, perReq } });
      const n = normalizeQuestions(raw.questions, { kit: { ...kit, questions: [...kit.questions, ...out.questions], counters: kit.counters }, category, validIds, fallbackIds: batch.map((r) => r.id) });
      out.questions.push(...n.questions); out.flashcards.push(...n.flashcards);
    } catch (err) { out.errors.push({ category, requirement_ids: batch.map((r) => r.id), code: err.code || 'ERROR', message: err.message }); }
  }
  return out;
}

const CATEGORY_FOR_KIND = { technical: 'technical', domain: 'technical', behavioural: 'behavioural' };

/** Last resort so a must-have never ships uncovered: a clearly-labelled generic question written by code. */
export function fallbackQuestion(kit, req) {
  const behav = req.kind === 'behavioural';
  const q = {
    id: nextId(kit, 'q'), requirement_ids: [req.id], category: CATEGORY_FOR_KIND[req.kind] || 'technical',
    prompt: behav ? `Tell me about a time you demonstrated this in practice: "${req.text}". What was the situation, what did you do, and what was the outcome?`
      : `The role asks for: "${req.text}". Describe your hands-on experience with this, a concrete problem you solved, and a trade-off you made.`,
    answer_outline: 'Generic template question (the model could not produce a specific one). Prepare: one concrete example, your exact contribution, the measurable result, and what you would do differently.',
    difficulty: req.priority === 'must' ? 2 : 1, origin: 'fallback', edited: false, pinned: false,
  };
  const f = { id: nextId(kit, 'f'), front: `Your strongest example for: ${req.text}`, back: 'Situation → your action → result → lesson. Have numbers ready.', requirement_ids: [req.id], question_id: q.id, origin: 'fallback', edited: false, pinned: false };
  return { question: q, flashcard: f };
}
export { CATEGORY_FOR_KIND };
