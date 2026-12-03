import crypto from 'node:crypto';
import { Kit } from '../models/index.js';
import { AppError } from '../errors.js';
import { jobQueue } from './jobs.js';
import { runKitPipeline, defaultDeps } from './runCase.js';
import { prepareRegeneration } from '../generation/regenerate.js';
import { validateKit } from '../kit/validate.js';
import { applyOps } from '../kit/ops.js';
import { recordReview, orderSession, practiceStats, weakSpots } from '../practice/session.js';

export const dedupeKey = ({ jd, company_url, days }) => crypto.createHash('sha256').update(`${String(jd).replace(/\s+/g, ' ').trim().toLowerCase()}|${String(company_url || '').trim().toLowerCase().replace(/\/+$/, '')}|${days}`).digest('hex');
const notFound = () => new AppError('NOT_FOUND', 'Kit not found.', { status: 404 });
const STALE_MS = 5 * 60_000;

/** Create (or return the existing) kit for identical input, then queue generation. Idempotent under double-submits. */
export async function createKit(userId, input) {
  const key = dedupeKey(input);
  try {
    const doc = await Kit.create({ userId, dedupeKey: key, input, status: 'queued' });
    enqueue(doc._id.toString()); return { id: doc._id.toString(), duplicate: false };
  } catch (err) {
    if (err?.code !== 11000) throw err;
    const existing = await Kit.findOne({ userId, dedupeKey: key }).select('status');
    if (existing.status === 'failed') { await retryKit(userId, existing._id.toString()); }
    return { id: existing._id.toString(), duplicate: true };
  }
}

export async function retryKit(userId, id) {
  const res = await Kit.updateOne({ _id: id, userId, status: 'failed' }, { $set: { status: 'queued', error: null, progress: [] } });
  if (!res.modifiedCount) throw new AppError('NOT_RETRYABLE', 'Only failed kits can be retried.', { status: 409 });
  enqueue(id);
}

function enqueue(id) { jobQueue.push(() => runJob(id)); }

async function runJob(id) {
  const claimed = await Kit.findOneAndUpdate({ _id: id, status: 'queued' }, { $set: { status: 'running', progress: [] } }, { new: true });
  if (!claimed) return; // someone else took it, or it was deleted
  const progress = [];
  const onProgress = async (e) => {
    const entry = { step: e.step, status: e.status, detail: e.detail, at: new Date().toISOString() };
    const i = progress.findIndex((p) => p.step === e.step);
    if (i >= 0) progress[i] = entry; else progress.push(entry);
    await Kit.updateOne({ _id: id }, { $set: { progress } }).catch(() => {});
  };
  try {
    const { jd, company_url, days } = claimed.input;
    const { kit, context } = await runKitPipeline({ jd, companyUrl: company_url, days, onProgress: (e) => { onProgress(e); } });
    await Kit.updateOne({ _id: id }, { $set: { kit, context, status: 'ready', error: null, title: kit.role.title || 'Untitled role', company: kit.source.company || '', progress } });
  } catch (err) {
    await Kit.updateOne({ _id: id }, { $set: { status: 'failed', error: { code: err.code || 'INTERNAL', message: err.message }, progress } });
  }
}

/** Server restarted mid-generation? Re-queue what never started, fail what was running (user can retry with one click). */
export async function recoverJobs() {
  await Kit.updateMany({ status: 'running' }, { $set: { status: 'failed', error: { code: 'INTERRUPTED', message: 'Generation was interrupted by a server restart. Retry to continue.' } } });
  const queued = await Kit.find({ status: 'queued' }).select('_id');
  queued.forEach((k) => enqueue(k._id.toString()));
}

export const summary = (d) => ({ id: d._id.toString(), title: d.title || d.input?.company_url || 'Generating…', company: d.company, status: d.status, days: d.input?.days, createdAt: d.createdAt, updatedAt: d.updatedAt, error: d.error, counts: d.kit ? { questions: d.kit.questions.length, flashcards: d.kit.flashcards.length, requirements: d.kit.role.requirements.length } : null });
export const listKits = async (userId) => (await Kit.find({ userId }).sort({ createdAt: -1 }).select('-kit -context -practice -progress').limit(100)).map(summary).map((s) => s);
export async function getKit(userId, id) {
  const d = await Kit.findOne({ _id: id, userId }).select('-context').lean().catch(() => null);
  if (!d) throw notFound();
  return { id: d._id.toString(), status: d.status, error: d.error, progress: d.progress, regen: d.regen, rev: d.rev, input: { company_url: d.input.company_url, days: d.input.days }, kit: d.kit };
}
export async function deleteKit(userId, id) { const r = await Kit.deleteOne({ _id: id, userId }).catch(() => ({ deletedCount: 0 })); if (!r.deletedCount) throw notFound(); }

/**
 * Compare-and-swap edit loop. Reads the latest kit, applies `fn` to a clone, writes only if `rev` is unchanged.
 * Concurrent edits (two tabs, a regeneration finishing while the user types) retry on the fresh state instead of
 * overwriting each other.
 */
export async function mutateKit(userId, id, fn, { strictSchedule = false } = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const doc = await Kit.findOne({ _id: id, userId }).select('kit rev status').lean().catch(() => null);
    if (!doc) throw notFound();
    if (doc.status !== 'ready' || !doc.kit) throw new AppError('KIT_NOT_READY', 'The kit is still being generated.', { status: 409 });
    const next = await fn(structuredClone(doc.kit));
    const v = validateKit(next, { daysRequested: next.schedule.days_available, strictSchedule });
    if (!v.ok) throw new AppError('KIT_INVALID', `That change would leave the kit invalid: ${v.errors[0]}`, { status: 422, details: v.errors });
    const res = await Kit.updateOne({ _id: id, userId, rev: doc.rev }, { $set: { kit: next }, $inc: { rev: 1 } });
    if (res.modifiedCount === 1) return { kit: next, rev: doc.rev + 1 };
  }
  throw new AppError('CONFLICT', 'Too many concurrent edits; please retry.', { status: 409 });
}
export const applyKitOps = (userId, id, ops) => mutateKit(userId, id, (kit) => applyOps(kit, ops));

const regenKey = (section, category) => (section === 'category' ? `questions-${category}` : section);

export async function startRegeneration(userId, id, { section, category, force }) {
  if (!['brief', 'category', 'schedule'].includes(section)) throw new AppError('INVALID_SECTION', 'section must be brief, category or schedule.');
  if (section === 'category' && !['technical', 'behavioural', 'system-design', 'company-fit'].includes(category)) throw new AppError('INVALID_SECTION', 'Unknown category.');
  const key = regenKey(section, category);
  const stale = new Date(Date.now() - STALE_MS).toISOString();
  const claimed = await Kit.findOneAndUpdate(
    { _id: id, userId, status: 'ready', $or: [{ [`regen.${key}`]: { $exists: false } }, { [`regen.${key}.status`]: { $ne: 'running' } }, { [`regen.${key}.at`]: { $lt: stale } }] },
    { $set: { [`regen.${key}`]: { status: 'running', at: new Date().toISOString() } } }, { new: true }).lean().catch(() => null);
  if (!claimed) { const exists = await Kit.exists({ _id: id, userId }); throw exists ? new AppError('ALREADY_RUNNING', 'This section is already being regenerated.', { status: 409 }) : notFound(); }

  jobQueue.push(async () => {
    try {
      const job = await prepareRegeneration({ kit: claimed.kit, context: claimed.context, section, category, force: !!force, deps: defaultDeps() });
      await mutateKit(userId, id, (kit) => { job.commit(kit); return kit; });
      await Kit.updateOne({ _id: id }, { $set: { [`regen.${key}`]: { status: 'done', at: new Date().toISOString() } } });
    } catch (err) {
      await Kit.updateOne({ _id: id }, { $set: { [`regen.${key}`]: { status: 'failed', at: new Date().toISOString(), error: { code: err.code || 'INTERNAL', message: err.message } } } });
    }
  });
  return { key };
}

export async function getPractice(userId, id) {
  const d = await Kit.findOne({ _id: id, userId }).select('kit practice status').lean().catch(() => null);
  if (!d) throw notFound(); if (!d.kit) throw new AppError('KIT_NOT_READY', 'The kit is still being generated.', { status: 409 });
  const now = new Date();
  return { order: orderSession(d.kit.flashcards, d.practice, now).map((c) => c.id), stats: practiceStats(d.kit.flashcards, d.practice, now), weak_spots: weakSpots(d.kit, d.practice), state: d.practice };
}
export async function reviewCard(userId, id, cardId, confidence) {
  const d = await Kit.findOne({ _id: id, userId }).select('kit practice').lean().catch(() => null);
  if (!d?.kit) throw notFound();
  if (!d.kit.flashcards.some((f) => f.id === cardId)) throw new AppError('NOT_FOUND', 'Flashcard not found.', { status: 404 });
  const next = recordReview(d.practice, cardId, confidence)[cardId];
  await Kit.updateOne({ _id: id, userId }, { $set: { [`practice.${cardId}`]: next } });
  return getPractice(userId, id);
}
