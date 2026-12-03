import { z } from 'zod';
import { scheduleViolations } from '../schedule/allocate.js';

const Req = z.object({ id: z.string().regex(/^r\d+$/), text: z.string().min(1), kind: z.enum(['technical', 'behavioural', 'domain']), priority: z.enum(['must', 'nice']) }).passthrough();
const Question = z.object({ id: z.string().regex(/^q\d+$/), requirement_ids: z.array(z.string()), category: z.enum(['technical', 'behavioural', 'system-design', 'company-fit']), prompt: z.string().min(1), answer_outline: z.string(), difficulty: z.number().int().min(1).max(3) }).passthrough();
const Flashcard = z.object({ id: z.string().regex(/^f\d+$/), front: z.string().min(1), back: z.string(), requirement_ids: z.array(z.string()) }).passthrough();
const Day = z.object({ day: z.number().int().min(1), focus: z.string(), question_ids: z.array(z.string()), minutes: z.number().int().min(0) });

export const KitSchema = z.object({
  source: z.object({ company: z.string(), company_url: z.string(), role: z.string(), location: z.string(), jd_chars: z.number().int().min(0), researched_at: z.string(), pages_used: z.array(z.string()) }).passthrough(),
  company_brief: z.object({ summary: z.string(), what_they_do: z.string(), sources: z.array(z.string()) }).passthrough(),
  role: z.object({ title: z.string(), seniority: z.string(), responsibilities: z.array(z.string()), requirements: z.array(Req) }).passthrough(),
  questions: z.array(Question),
  flashcards: z.array(Flashcard),
  schedule: z.object({ days_available: z.number().int().min(1), days: z.array(Day) }).passthrough(),
  coverage: z.object({ uncovered_requirement_ids: z.array(z.string()), passes: z.number().int().min(0) }).passthrough(),
}).passthrough();

/** Structural (zod) + referential checks. `daysRequested` enforces the schedule length invariant. */
export function validateKit(kit, { daysRequested, strictSchedule = true } = {}) {
  const parsed = KitSchema.safeParse(kit);
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  if (!parsed.success) return { ok: false, errors };
  const reqIds = new Set(kit.role.requirements.map((r) => r.id));
  const dup = (items, label) => { const s = new Set(); for (const i of items) { if (s.has(i.id)) errors.push(`duplicate ${label} id ${i.id}`); s.add(i.id); } };
  dup(kit.role.requirements, 'requirement'); dup(kit.questions, 'question'); dup(kit.flashcards, 'flashcard');
  for (const q of kit.questions) {
    for (const id of q.requirement_ids) if (!reqIds.has(id)) errors.push(`question ${q.id} references unknown requirement ${id}`);
    if (!q.requirement_ids.length && q.origin !== 'user') errors.push(`question ${q.id} covers no requirement`);
  }
  for (const f of kit.flashcards) for (const id of f.requirement_ids) if (!reqIds.has(id)) errors.push(`flashcard ${f.id} references unknown requirement ${id}`);
  for (const id of kit.coverage.uncovered_requirement_ids) if (!reqIds.has(id)) errors.push(`coverage lists unknown requirement ${id}`);
  const days = daysRequested ?? kit.schedule.days_available;
  const sv = scheduleViolations({ schedule: kit.schedule, questions: kit.questions, requirements: kit.role.requirements, daysRequested: days });
  errors.push(...(strictSchedule ? sv : sv.filter((e) => !/is not scheduled/.test(e)))); // a hand-edited schedule may lag behind; flagged via schedule.stale instead
  return { ok: errors.length === 0, errors };
}
