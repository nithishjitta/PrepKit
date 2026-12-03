import { z } from 'zod';
import { AppError } from '../errors.js';
import { planCategories, generateForCategory, CATEGORY_FOR_KIND } from './questions.js';
import { ensureCoverage } from './coverage-loop.js';
import { briefPrompt } from '../llm/prompts.js';
import { mergeCategory, canReplaceBrief, canReplaceSchedule, isProtected } from '../kit/state.js';
import { allocateSchedule } from '../schedule/allocate.js';
import { syncSchedule, refreshCoverage } from '../kit/ops.js';
import { syncCounters } from '../kit/ids.js';
import { clip } from '../util.js';

const BriefOut = z.object({ summary: z.string().default(''), what_they_do: z.string().default('') });

/**
 * Phase 1 (slow, no persistence): ask the model for fresh material using a SNAPSHOT of the kit.
 * Returns a `commit(latestKit)` function that is cheap, synchronous, and safe to run inside a CAS loop.
 * Phase 2 (`commit`): merge into the LATEST kit, so edits made while the model was working are preserved.
 */
export async function prepareRegeneration({ kit: snapshot, context, section, category, force = false, deps }) {
  const { llm } = deps;
  const hiring = context?.hiring || snapshot.interview_process || { found: false, stages: [] };

  if (section === 'brief') {
    if (!canReplaceBrief(snapshot) && !force) throw new AppError('WOULD_OVERWRITE_EDITS', 'The brief has manual edits. Regenerate with force to replace them.', { status: 409 });
    const pages = (context?.pages || []).slice(0, 3);
    let brief;
    if (!pages.length) brief = { summary: snapshot.company_brief.summary, what_they_do: snapshot.company_brief.what_they_do, grounded: false, unchanged: true };
    else {
      const p = briefPrompt({ pages, company: snapshot.source.company, role: snapshot.role.title });
      const raw = await llm.json({ task: 'company_brief', ...p, input: { pages }, schema: BriefOut, maxTokens: 600, fast: true, temperature: 0.4 });
      brief = { summary: clip(raw.summary, 900), what_they_do: clip(raw.what_they_do, 600), grounded: true };
    }
    return { commit: (kit) => { if (!brief.unchanged) { Object.assign(kit.company_brief, { summary: brief.summary, what_they_do: brief.what_they_do, grounded: true, edited: false }); } } };
  }

  if (section === 'schedule') {
    if (!canReplaceSchedule(snapshot) && !force) throw new AppError('WOULD_OVERWRITE_EDITS', 'The schedule has manual edits. Regenerate with force to replace them.', { status: 409 });
    return { commit: (kit) => { kit.schedule = { ...allocateSchedule({ questions: kit.questions, requirements: kit.role.requirements, daysAvailable: kit.schedule.days_available }), edited: false, stale: false }; } };
  }

  if (section === 'category') {
    const plan = planCategories({ requirements: snapshot.role.requirements, role: snapshot.role, hiring, hasCompanyInfo: (context?.pages || []).length > 0 })
      .find((p) => p.category === category);
    // A category the user created by hand (e.g. moved a question into 'company-fit') can still be regenerated against sensible requirements.
    const requirements = plan?.requirements?.length ? plan.requirements
      : snapshot.role.requirements.filter((r) => (CATEGORY_FOR_KIND[r.kind] || 'technical') === category);
    if (!requirements.length) throw new AppError('NOTHING_TO_GENERATE', `No requirements map to "${category}", so there is nothing to regenerate.`, { status: 422 });
    const scratch = structuredClone(snapshot);
    scratch.questions = scratch.questions.filter((q) => q.category !== category || isProtected(q));
    const keptQ = new Set(scratch.questions.map((q) => q.id)); const keptF = new Set(scratch.flashcards.map((f) => f.id));
    const gen = await generateForCategory({ llm, kit: scratch, category, requirements, hiring, briefSummary: snapshot.company_brief.summary, mode: 'regen', perReq: 2 });
    if (!gen.questions.length) throw new AppError('GENERATION_FAILED', `The model returned no usable ${category} questions (${gen.errors[0]?.message || 'empty output'}). Your existing questions were left untouched.`, { status: 502 });
    scratch.questions.push(...gen.questions); scratch.flashcards.push(...gen.flashcards);
    const scopeIds = new Set(requirements.map((r) => r.id));
    // second pass restricted to this section's requirements: only gaps THIS regeneration opened, never ones the user created by deleting things elsewhere
    await ensureCoverage({ llm, kit: scratch, hiring, briefSummary: snapshot.company_brief.summary, restrictIds: scopeIds, maxGapPasses: 1 });
    const fresh = { questions: scratch.questions.filter((q) => !keptQ.has(q.id)), flashcards: scratch.flashcards.filter((f) => !keptF.has(f.id)) };
    return {
      commit: (kit) => {
        // re-number against the LATEST counters so ids never collide with anything added while the model worked
        syncCounters(kit);
        const remap = new Map();
        const renum = (item, prefix) => { const old = item.id; item.id = `${prefix}${++kit.counters[prefix]}`; remap.set(old, item.id); };
        const next = { questions: structuredClone(fresh.questions), flashcards: structuredClone(fresh.flashcards) };
        next.questions.forEach((q) => renum(q, 'q'));
        next.flashcards.forEach((f) => { renum(f, 'f'); f.question_id = remap.get(f.question_id) || null; });
        const live = new Set(kit.role.requirements.map((r) => r.id)); // requirements may have been deleted meanwhile
        next.questions.forEach((q) => { q.requirement_ids = q.requirement_ids.filter((id) => live.has(id)); });
        next.questions = next.questions.filter((q) => q.requirement_ids.length);
        const qset = new Set(next.questions.map((q) => q.id));
        next.flashcards = next.flashcards.filter((f) => !f.question_id || qset.has(f.question_id));
        const info = mergeCategory(kit, category, next);
        syncSchedule(kit); refreshCoverage(kit); return info;
      },
    };
  }
  throw new AppError('INVALID_SECTION', `Unknown section "${section}".`, { status: 400 });
}
