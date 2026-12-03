import { z } from 'zod';
import { AppError } from '../errors.js';
import { nextId } from './ids.js';
import { allocateSchedule } from '../schedule/allocate.js';
import { checkCoverage } from './coverage.js';

const Cat = z.enum(['technical', 'behavioural', 'system-design', 'company-fit']);
const Diff = z.number().int().min(1).max(3);
const Str = (n) => z.string().max(n);
const Ids = z.array(z.string().max(12)).max(20);

export const OpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('updateBrief'), patch: z.object({ summary: Str(2000).optional(), what_they_do: Str(1500).optional() }) }),
  z.object({ op: z.literal('updateRole'), patch: z.object({ title: Str(160).optional(), seniority: Str(60).optional() }) }),
  z.object({ op: z.literal('updateRequirement'), id: z.string(), patch: z.object({ text: Str(300).optional(), priority: z.enum(['must', 'nice']).optional(), kind: z.enum(['technical', 'behavioural', 'domain']).optional() }) }),
  z.object({ op: z.literal('addRequirement'), requirement: z.object({ text: Str(300).min(1), priority: z.enum(['must', 'nice']).default('must'), kind: z.enum(['technical', 'behavioural', 'domain']).default('technical') }) }),
  z.object({ op: z.literal('deleteRequirement'), id: z.string() }),
  z.object({ op: z.literal('updateQuestion'), id: z.string(), patch: z.object({ prompt: Str(800).min(1).optional(), answer_outline: Str(1500).optional(), difficulty: Diff.optional(), requirement_ids: Ids.optional() }) }),
  z.object({ op: z.literal('addQuestion'), category: Cat, question: z.object({ prompt: Str(800).min(1), answer_outline: Str(1500).default(''), difficulty: Diff.default(2), requirement_ids: Ids.default([]) }), index: z.number().int().min(0).optional() }),
  z.object({ op: z.literal('deleteQuestion'), id: z.string() }),
  z.object({ op: z.literal('moveQuestion'), id: z.string(), category: Cat, index: z.number().int().min(0) }),
  z.object({ op: z.literal('pin'), kind: z.enum(['question', 'flashcard']), id: z.string(), pinned: z.boolean() }),
  z.object({ op: z.literal('updateFlashcard'), id: z.string(), patch: z.object({ front: Str(400).min(1).optional(), back: Str(800).optional() }) }),
  z.object({ op: z.literal('addFlashcard'), card: z.object({ front: Str(400).min(1), back: Str(800).default(''), requirement_ids: Ids.default([]) }), index: z.number().int().min(0).optional() }),
  z.object({ op: z.literal('deleteFlashcard'), id: z.string() }),
  z.object({ op: z.literal('moveFlashcard'), id: z.string(), index: z.number().int().min(0) }),
  z.object({ op: z.literal('updateDay'), day: z.number().int().min(1), patch: z.object({ focus: Str(300) }) }),
]);

const find = (list, id, label) => { const i = list.findIndex((x) => x.id === id); if (i < 0) throw new AppError('NOT_FOUND', `${label} ${id} not found.`, { status: 404 }); return i; };
const validReqIds = (kit, ids) => ids.filter((id) => kit.role.requirements.some((r) => r.id === id));

/** Re-derive the schedule after content changes — but never overwrite a schedule the user edited by hand. */
export function syncSchedule(kit) {
  const qids = new Set(kit.questions.map((q) => q.id));
  if (!kit.schedule.edited) {
    kit.schedule = { ...allocateSchedule({ questions: kit.questions, requirements: kit.role.requirements, daysAvailable: kit.schedule.days_available }), edited: false, stale: false };
  } else {
    kit.schedule.days.forEach((d) => { d.question_ids = d.question_ids.filter((id) => qids.has(id)); });
    const scheduled = new Set(kit.schedule.days.flatMap((d) => d.question_ids));
    kit.schedule.stale = kit.questions.some((q) => !scheduled.has(q.id));
  }
}
export function refreshCoverage(kit) {
  const c = checkCoverage(kit.role.requirements, kit.questions);
  kit.coverage.uncovered_requirement_ids = c.uncovered_requirement_ids;
}

/** Insert `item` so it becomes the `index`-th item of `category` within the flat questions array. */
function placeInCategory(questions, item, category, index) {
  const rest = questions.filter((q) => q.id !== item.id);
  const inCat = rest.map((q, i) => ({ q, i })).filter((x) => x.q.category === category);
  const clamped = Math.min(index, inCat.length);
  const at = clamped < inCat.length ? inCat[clamped].i : inCat.length ? inCat[inCat.length - 1].i + 1 : rest.length;
  rest.splice(at, 0, item); return rest;
}

/** Apply one op in place. Content edits mark `edited`; cross-category moves pin. Pure data, no I/O. */
export function applyOp(kit, op) {
  let touchedQuestions = false;
  switch (op.op) {
    case 'updateBrief': Object.assign(kit.company_brief, op.patch, { edited: true }); break;
    case 'updateRole': Object.assign(kit.role, op.patch); break;
    case 'updateRequirement': { const r = kit.role.requirements[find(kit.role.requirements, op.id, 'Requirement')]; Object.assign(r, op.patch); touchedQuestions = true; break; }
    case 'addRequirement': kit.role.requirements.push({ id: nextId(kit, 'r'), ...op.requirement, evidence: '', origin: 'user' }); touchedQuestions = true; break;
    case 'deleteRequirement': {
      kit.role.requirements.splice(find(kit.role.requirements, op.id, 'Requirement'), 1);
      kit.questions.forEach((q) => { q.requirement_ids = q.requirement_ids.filter((x) => x !== op.id); });
      kit.flashcards.forEach((f) => { f.requirement_ids = f.requirement_ids.filter((x) => x !== op.id); });
      touchedQuestions = true; break;
    }
    case 'updateQuestion': {
      const q = kit.questions[find(kit.questions, op.id, 'Question')];
      const { requirement_ids, ...rest } = op.patch;
      Object.assign(q, rest); if (requirement_ids) q.requirement_ids = validReqIds(kit, requirement_ids);
      q.edited = true; touchedQuestions = rest.difficulty !== undefined || !!requirement_ids; break;
    }
    case 'addQuestion': {
      const q = { id: nextId(kit, 'q'), category: op.category, ...op.question, requirement_ids: validReqIds(kit, op.question.requirement_ids), origin: 'user', edited: false, pinned: true };
      kit.questions = placeInCategory(kit.questions, q, op.category, op.index ?? Number.MAX_SAFE_INTEGER); touchedQuestions = true; break;
    }
    case 'deleteQuestion': {
      kit.questions.splice(find(kit.questions, op.id, 'Question'), 1);
      kit.flashcards.forEach((f) => { if (f.question_id === op.id) f.question_id = null; });
      touchedQuestions = true; break;
    }
    case 'moveQuestion': {
      const q = kit.questions[find(kit.questions, op.id, 'Question')];
      if (q.category !== op.category) { q.category = op.category; q.pinned = true; touchedQuestions = true; }
      kit.questions = placeInCategory(kit.questions, q, op.category, op.index); break;
    }
    case 'pin': { const list = op.kind === 'question' ? kit.questions : kit.flashcards; list[find(list, op.id, op.kind)].pinned = op.pinned; break; }
    case 'updateFlashcard': { const f = kit.flashcards[find(kit.flashcards, op.id, 'Flashcard')]; Object.assign(f, op.patch, { edited: true }); break; }
    case 'addFlashcard': {
      const f = { id: nextId(kit, 'f'), ...op.card, requirement_ids: validReqIds(kit, op.card.requirement_ids), question_id: null, origin: 'user', edited: false, pinned: true };
      kit.flashcards.splice(Math.min(op.index ?? kit.flashcards.length, kit.flashcards.length), 0, f); break;
    }
    case 'deleteFlashcard': kit.flashcards.splice(find(kit.flashcards, op.id, 'Flashcard'), 1); break;
    case 'moveFlashcard': { const i = find(kit.flashcards, op.id, 'Flashcard'); const [f] = kit.flashcards.splice(i, 1); kit.flashcards.splice(Math.min(op.index, kit.flashcards.length), 0, f); break; }
    case 'updateDay': { const d = kit.schedule.days.find((x) => x.day === op.day); if (!d) throw new AppError('NOT_FOUND', `Day ${op.day} not found.`, { status: 404 }); d.focus = op.patch.focus; kit.schedule.edited = true; break; }
    default: throw new AppError('INVALID_OP', `Unknown operation ${op.op}`);
  }
  return touchedQuestions;
}

/** Apply a batch of ops atomically (all-or-nothing on the clone), then re-sync derived state once. */
export function applyOps(kit, rawOps) {
  const ops = z.array(OpSchema).min(1).max(50).parse(rawOps);
  const next = structuredClone(kit); let touched = false;
  for (const op of ops) touched = applyOp(next, op) || touched;
  if (touched) { syncSchedule(next); }
  refreshCoverage(next);
  return next;
}
