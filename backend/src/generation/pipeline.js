import { z } from 'zod';
import { AppError } from '../errors.js';
import { extractRequirements } from '../extraction/requirements.js';
import { crawlCompany } from '../retrieval/crawler.js';
import { findDiscussion } from '../retrieval/discussion.js';
import { hiringProcessPrompt, briefPrompt } from '../llm/prompts.js';
import { planCategories, generateForCategory } from './questions.js';
import { ensureCoverage } from './coverage-loop.js';
import { allocateSchedule } from '../schedule/allocate.js';
import { validateKit } from '../kit/validate.js';
import { syncCounters } from '../kit/ids.js';
import { clip, wordCount } from '../util.js';
import { config } from '../config.js';

const MAX_JD = 12000;
const HiringOut = z.object({ found: z.boolean().default(false), summary: z.string().default(''), stages: z.array(z.any()).default([]), source: z.string().default('none') });
const BriefOut = z.object({ summary: z.string().default(''), what_they_do: z.string().default('') });
const STAGE_TYPES = ['screen', 'take-home', 'technical', 'system-design', 'behavioural', 'onsite', 'other'];

export function companyNameFromUrl(url) {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);
    if (['localhost', '127.0.0.1', '::1'].includes(u.hostname)) { const seg = u.pathname.split('/').filter(Boolean)[0]; return seg ? seg.replace(/[-_]/g, ' ') : ''; }
    const labels = u.hostname.replace(/^www\./, '').split('.'); return labels.length > 1 ? labels[labels.length - 2] : labels[0];
  } catch { return ''; }
}
const titleCase = (s) => String(s).replace(/\b\w/g, (c) => c.toUpperCase());

export function validateInput({ jd, companyUrl, days }) {
  if (typeof jd !== 'string' || !jd.trim()) throw new AppError('INVALID_INPUT', 'Job description is empty.');
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new AppError('INVALID_INPUT', 'days must be an integer between 1 and 90.');
  if (companyUrl != null && typeof companyUrl !== 'string') throw new AppError('INVALID_INPUT', 'company_url must be a string.');
}

/** Normalise the hiring-process object the model returned; never trust stage types blindly. */
function cleanHiring(raw, sourcesUsed) {
  const stages = (raw.stages || []).map((s) => ({ name: clip(String(s?.name ?? ''), 80), type: STAGE_TYPES.includes(s?.type) ? s.type : 'other', detail: clip(String(s?.detail ?? ''), 200) })).filter((s) => s.name).slice(0, 8);
  const found = raw.found && stages.length > 0;
  return { found, summary: found ? clip(raw.summary, 600) : '', stages: found ? stages : [], source: found ? raw.source : 'none', sources: found ? sourcesUsed : [] };
}

/**
 * The research → generate → verify pipeline. Each step depends on what the previous found:
 *   requirements → crawl → discussion → hiring-process analysis → brief → per-category questions
 *   → coverage loop (second pass) → deterministic schedule → structural validation.
 * `deps`: { llm, fetcher, discussion? }.  Returns { kit, context }.
 */
export async function runPipeline({ jd, companyUrl, days, deps, onProgress = () => {} }) {
  validateInput({ jd, companyUrl, days });
  const { llm, fetcher } = deps;
  const notes = [];
  const step = async (name, label, fn) => {
    onProgress({ step: name, status: 'running', detail: label });
    try { const r = await fn(); onProgress({ step: name, status: 'done', detail: r?.detail ?? label }); return r?.value ?? r; }
    catch (err) { onProgress({ step: name, status: 'failed', detail: err.message }); throw err; }
  };
  const soft = async (name, label, fn, fallback) => {
    try { return await step(name, label, fn); } catch (err) {
      onProgress({ step: name, status: 'skipped', detail: `${err.message}` }); notes.push({ level: 'warning', code: err.code || 'STEP_FAILED', message: `${label} failed: ${err.message}` }); return fallback;
    }
  };

  let text = jd.trim();
  if (text.length > MAX_JD) { notes.push({ level: 'info', code: 'JD_TRUNCATED', message: `Description truncated to ${MAX_JD} characters.` }); text = text.slice(0, MAX_JD); }

  // 1. Requirements (pasted text needs no retrieval). Fatal if the model is unusable: there is nothing to build on.
  const role = await step('extract_requirements', 'Extracting requirements from the job description', async () => {
    const r = await extractRequirements({ jd: text, llm });
    return { value: r, detail: `${r.requirements.length} requirement(s) found${r.dropped.length ? `, ${r.dropped.length} ungrounded item(s) discarded` : ''}` };
  });
  if (role.thin) notes.push({ level: 'warning', code: 'THIN_JD', message: `The description is thin (${wordCount(text)} words, ${role.requirements.length} requirement(s) found). This kit is deliberately small: nothing was invented to fill it out.` });
  if (role.dropped.length) notes.push({ level: 'info', code: 'UNGROUNDED_DISCARDED', message: `${role.dropped.length} model-suggested requirement(s) were discarded because they are not in the description.` });

  const company = role.company || titleCase(companyNameFromUrl(companyUrl || ''));

  // 2. Crawl the company site (rank links, fetch best, follow hiring links). Never fatal.
  const crawl = await soft('crawl_company', 'Crawling the company site', async () => {
    if (!companyUrl?.trim()) { const e = new AppError('NO_COMPANY_URL', 'No company URL was given.'); throw e; }
    const c = await crawlCompany({ companyUrl, fetcher, maxPages: config.retrieval.maxPages });
    return { value: c, detail: `${c.pages.length} page(s) fetched, ${c.skipped.length} skipped${c.hiringFound ? ', hiring page found' : ''}` };
  }, { pages: [], skipped: [], reachable: false, hiringFound: false });
  if (!crawl.reachable) notes.push({ level: 'warning', code: 'COMPANY_UNREACHABLE', message: crawl.skipped[0] ? `Company site could not be read (${crawl.skipped[0].reason}). The brief is based on the job description only.` : 'No company site was read. The brief is based on the job description only.' });
  else if (!crawl.hiringFound) notes.push({ level: 'info', code: 'NO_HIRING_PAGE', message: 'No page describing the hiring process was found on the company site.' });
  const injected = crawl.pages.reduce((s, p) => s + (p.injectionLinesRemoved || 0), 0);
  if (injected) notes.push({ level: 'warning', code: 'PROMPT_INJECTION_STRIPPED', message: `${injected} line(s) on fetched pages looked like instructions to an AI and were removed before use.` });

  // 3. Public discussion of the interview process. Never fatal.
  const discussion = await soft('find_discussion', 'Searching public discussion of the interview process', async () => {
    if (!config.retrieval.discussionEnabled) return { value: { found: false, items: [], reason: 'Discussion search disabled.' }, detail: 'disabled' };
    const finder = deps.discussion || findDiscussion;
    const d = await finder({ companyName: company, fetcher });
    return { value: d, detail: d.found ? `${d.items.length} relevant comment(s)` : d.reason };
  }, { found: false, items: [], reason: 'Discussion search failed.' });
  if (!discussion.found) notes.push({ level: 'info', code: 'NO_DISCUSSION', message: discussion.reason || 'No public discussion found.' });

  // 4. What does the hiring process look like? This changes which categories we generate.
  const hiringPages = crawl.pages.filter((p) => p.hiringSignal > 0 || p.kind === 'hiring').slice(0, 3);
  const hiring = await soft('analyze_hiring', 'Reading the hiring process', async () => {
    if (!hiringPages.length && !discussion.items.length) return { value: cleanHiring({ found: false }, []), detail: 'nothing to analyse' };
    const p = hiringProcessPrompt({ pages: hiringPages, discussion: discussion.items });
    const raw = await llm.json({ task: 'hiring_process', ...p, input: { pages: hiringPages, discussion: discussion.items }, schema: HiringOut, maxTokens: 900, fast: true, temperature: 0.1 });
    const h = cleanHiring(raw, [...hiringPages.map((x) => x.url), ...discussion.items.map((x) => x.url)]);
    return { value: h, detail: h.found ? `${h.stages.length} stage(s): ${h.stages.map((s) => s.type).join(', ')}` : 'no explicit process described' };
  }, cleanHiring({ found: false }, []));

  // 5. Company brief — honest when there is nothing to base it on.
  const briefPages = crawl.pages.filter((p) => p.kind !== 'hiring' || crawl.pages.length < 3).slice(0, 3);
  const brief = await soft('write_brief', 'Writing the company brief', async () => {
    if (!crawl.pages.length) return { value: { summary: `We could not read ${company || 'the company'}'s website, so no company research is included. Use the role breakdown and questions, and research the company yourself before the interview.`, what_they_do: '', sources: [], grounded: false }, detail: 'no sources — honest brief' };
    const p = briefPrompt({ pages: briefPages, company, role: role.title });
    const raw = await llm.json({ task: 'company_brief', ...p, input: { pages: briefPages }, schema: BriefOut, maxTokens: 600, fast: true, temperature: 0.2 });
    return { value: { summary: clip(raw.summary, 900), what_they_do: clip(raw.what_they_do, 600), sources: briefPages.map((x) => x.url), grounded: true }, detail: `based on ${briefPages.length} page(s)` };
  }, { summary: 'The company brief could not be generated automatically.', what_they_do: '', sources: [], grounded: false });

  const kit = {
    source: { company, company_url: companyUrl || '', role: role.title, location: role.location, jd_chars: jd.length, researched_at: new Date().toISOString(), pages_used: crawl.pages.map((p) => p.url), thin_jd: role.thin, company_reachable: crawl.reachable, hiring_page_found: crawl.hiringFound },
    company_brief: { summary: brief.summary, what_they_do: brief.what_they_do, sources: brief.sources, edited: false, grounded: brief.grounded },
    role: { title: role.title, seniority: role.seniority, responsibilities: role.responsibilities, requirements: role.requirements },
    questions: [], flashcards: [],
    schedule: { days_available: days, days: [] },
    coverage: { uncovered_requirement_ids: role.requirements.map((r) => r.id), passes: 0 },
    interview_process: hiring,
    research: { pages: crawl.pages.map((p) => ({ url: p.url, title: p.title, kind: p.kind, hiring_signal: p.hiringSignal })), skipped: crawl.skipped, discussion: { found: discussion.found, count: discussion.items.length, reason: discussion.reason, sources: discussion.items.map((i) => i.url) } },
    notes, counters: { q: 0, f: 0, r: role.requirements.length }, meta: { schema: 1, generated_at: new Date().toISOString() },
  };

  // 6. Questions: one separately-instructed call per category (and per requirement chunk).
  const plan = planCategories({ requirements: kit.role.requirements, role: kit.role, hiring, hasCompanyInfo: crawl.pages.length > 0 });
  const genErrors = [];
  for (const p of plan) {
    await soft(`questions:${p.category}`, `Generating ${p.category} questions (${p.requirements.length} requirement(s))`, async () => {
      const gen = await generateForCategory({ llm, kit, category: p.category, requirements: p.requirements, hiring, briefSummary: kit.company_brief.grounded ? kit.company_brief.summary : '', mode: 'first', perReq: 2 });
      kit.questions.push(...gen.questions); kit.flashcards.push(...gen.flashcards); genErrors.push(...gen.errors);
      return { value: gen, detail: `${gen.questions.length} question(s)${gen.errors.length ? `, ${gen.errors.length} call(s) failed` : ''}` };
    }, null);
  }
  for (const e of genErrors) notes.push({ level: 'warning', code: 'CATEGORY_CALL_FAILED', message: `${e.category} generation failed (${e.code}); gaps were handled by the coverage pass.` });

  // 7. Second pass: deterministic coverage check → regenerate gaps → check again → template fallback.
  await step('coverage_check', 'Checking every requirement has a question', async () => {
    const { errors, fallbackIds } = await ensureCoverage({ llm, kit, hiring, briefSummary: kit.company_brief.summary, onProgress: (d) => onProgress({ step: 'coverage_check', status: 'running', detail: d }) });
    for (const e of errors) notes.push({ level: 'warning', code: 'GAP_CALL_FAILED', message: `Gap generation for ${e.category} failed (${e.code}).` });
    if (fallbackIds.length) notes.push({ level: 'warning', code: 'FALLBACK_QUESTIONS', message: `The model could not write questions for ${fallbackIds.join(', ')}; generic template questions (marked "template") were used so they are not left uncovered.` });
    return { value: null, detail: `${kit.coverage.passes} coverage check(s), ${kit.coverage.uncovered_requirement_ids.length} uncovered` };
  });

  // 8. Schedule — arithmetic in code.
  await step('build_schedule', `Building a ${days}-day schedule`, async () => {
    kit.schedule = { ...allocateSchedule({ questions: kit.questions, requirements: kit.role.requirements, daysAvailable: days }), edited: false, stale: false };
    return { value: null, detail: `${kit.schedule.days.length} days, ${kit.schedule.days.reduce((s, d) => s + d.minutes, 0)} minutes total` };
  });

  // 9. Validate before returning/saving.
  syncCounters(kit);
  await step('validate', 'Validating the kit structure', async () => {
    const v = validateKit(kit, { daysRequested: days });
    if (!v.ok) throw new AppError('KIT_INVALID', `Generated kit failed validation: ${v.errors.slice(0, 3).join('; ')}`, { details: v.errors });
    return { value: null, detail: 'valid' };
  });

  const context = {
    company_name: company, hiring,
    pages: crawl.pages.map((p) => ({ url: p.url, kind: p.kind, text: clip(p.text, 3000) })),
    discussion: discussion.items,
  };
  return { kit, context };
}
