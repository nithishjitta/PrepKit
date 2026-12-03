import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline } from '../src/generation/pipeline.js';
import { createFetcher } from '../src/retrieval/fetcher.js';
import { createMockLlm } from '../src/llm/mock.js';
import { applyOps } from '../src/kit/ops.js';
import { prepareRegeneration } from '../src/generation/regenerate.js';
import { validateKit } from '../src/kit/validate.js';
import { startSite } from './fixtures/site.js';
import { JD_SENIOR } from './fixtures/cases.js';

async function build(site) {
  const deps = { llm: createMockLlm({ dropFirstPassGap: false }), fetcher: createFetcher({ minDelayMs: 0, retries: 0 }), discussion: async () => ({ found: false, items: [], reason: 'x' }) };
  const { kit, context } = await runPipeline({ jd: JD_SENIOR, companyUrl: `${site.base}/acme/`, days: 5, deps });
  return { kit, context, deps };
}
const byCat = (kit, c) => kit.questions.filter((q) => q.category === c);

test('regenerating a category keeps hand-written, edited and pinned items — and replaces the rest', async (t) => {
  const site = await startSite(); t.after(() => site.close());
  let { kit, context, deps } = await build(site);
  const tech = byCat(kit, 'technical'); assert.ok(tech.length >= 4);
  const [a, b, c, d] = tech;
  kit = applyOps(kit, [
    { op: 'updateQuestion', id: a.id, patch: { prompt: 'My own rewrite of the first question' } },
    { op: 'pin', kind: 'question', id: b.id, pinned: true },
    { op: 'addQuestion', category: 'technical', question: { prompt: 'Hand-written: explain event loop phases', requirement_ids: ['r1'] } },
    { op: 'updateBrief', patch: { summary: 'My edited brief' } },
    { op: 'updateFlashcard', id: kit.flashcards[0].id, patch: { back: 'My flashcard answer' } },
  ]);
  const handId = kit.questions.find((q) => q.prompt.startsWith('Hand-written')).id;
  const behaviouralBefore = JSON.stringify(byCat(kit, 'behavioural'));

  const job = await prepareRegeneration({ kit, context, section: 'category', category: 'technical', deps });
  // the user keeps editing WHILE the model is "thinking": this edit lands before the commit
  kit = applyOps(kit, [{ op: 'updateQuestion', id: c.id, patch: { prompt: 'Edited during regeneration' } }]);
  job.commit(kit);

  const after = byCat(kit, 'technical').map((q) => q.id);
  for (const keep of [a.id, b.id, c.id, handId]) assert.ok(after.includes(keep), `${keep} survived`);
  assert.ok(!after.includes(d.id), 'untouched generated question was replaced');
  assert.equal(kit.questions.find((q) => q.id === a.id).prompt, 'My own rewrite of the first question');
  assert.equal(kit.questions.find((q) => q.id === c.id).prompt, 'Edited during regeneration');
  assert.equal(JSON.stringify(byCat(kit, 'behavioural')), behaviouralBefore, 'other categories untouched');
  assert.equal(kit.company_brief.summary, 'My edited brief'); assert.equal(kit.flashcards[0].back, 'My flashcard answer');
  const ids = kit.questions.map((q) => q.id); assert.equal(new Set(ids).size, ids.length, 'no id reuse/collision');
  assert.ok(validateKit(kit, { daysRequested: 5 }).ok, 'kit and schedule are consistent after merge');
});

test('regenerating the brief or schedule refuses to overwrite manual edits without force', async (t) => {
  const site = await startSite(); t.after(() => site.close());
  let { kit, context, deps } = await build(site);
  kit = applyOps(kit, [{ op: 'updateBrief', patch: { summary: 'mine' } }, { op: 'updateDay', day: 1, patch: { focus: 'My plan' } }]);
  await assert.rejects(prepareRegeneration({ kit, context, section: 'brief', deps }), (e) => e.code === 'WOULD_OVERWRITE_EDITS');
  await assert.rejects(prepareRegeneration({ kit, context, section: 'schedule', deps }), (e) => e.code === 'WOULD_OVERWRITE_EDITS');
  const j = await prepareRegeneration({ kit, context, section: 'schedule', force: true, deps }); j.commit(kit);
  assert.notEqual(kit.schedule.days[0].focus, 'My plan'); assert.ok(validateKit(kit, { daysRequested: 5 }).ok);
});

test('failed generation leaves the kit untouched', async (t) => {
  const site = await startSite(); t.after(() => site.close());
  const { kit, context } = await build(site); const before = JSON.stringify(kit);
  const broken = { llm: { json: async () => { throw new Error('rate limited forever'); } } };
  await assert.rejects(prepareRegeneration({ kit, context, section: 'category', category: 'technical', deps: broken }), (e) => e.code === 'GENERATION_FAILED');
  assert.equal(JSON.stringify(kit), before);
});

test('reorder, cross-category move (pins), delete and add keep ids stable and schedule consistent', async (t) => {
  const site = await startSite(); t.after(() => site.close());
  let { kit } = await build(site);
  const tech = byCat(kit, 'technical'); const [a, b] = tech;
  kit = applyOps(kit, [{ op: 'moveQuestion', id: b.id, category: 'technical', index: 0 }]);
  assert.equal(byCat(kit, 'technical')[0].id, b.id);
  kit = applyOps(kit, [{ op: 'moveQuestion', id: a.id, category: 'behavioural', index: 0 }]);
  const moved = kit.questions.find((q) => q.id === a.id); assert.equal(moved.category, 'behavioural'); assert.equal(moved.pinned, true); assert.equal(byCat(kit, 'behavioural')[0].id, a.id);
  const maxBefore = Math.max(...kit.questions.map((q) => Number(q.id.slice(1))));
  kit = applyOps(kit, [{ op: 'deleteQuestion', id: b.id }, { op: 'addQuestion', category: 'technical', question: { prompt: 'Brand new question here' } }]);
  assert.ok(!kit.questions.some((q) => q.id === b.id));
  const added = kit.questions.find((q) => q.prompt === 'Brand new question here'); assert.ok(Number(added.id.slice(1)) > maxBefore, 'ids never reused');
  const scheduled = kit.schedule.days.flatMap((d) => d.question_ids); assert.ok(!scheduled.includes(b.id)); assert.ok(scheduled.includes(added.id));
  assert.ok(validateKit(kit, { daysRequested: 5 }).ok);
  assert.throws(() => applyOps(kit, [{ op: 'updateQuestion', id: 'q9999', patch: { prompt: 'x' } }]), /not found/i);
});

test('ops are all-or-nothing and validated', async (t) => {
  const site = await startSite(); t.after(() => site.close());
  const { kit } = await build(site); const before = JSON.stringify(kit);
  assert.throws(() => applyOps(kit, [{ op: 'updateQuestion', id: kit.questions[0].id, patch: { prompt: 'ok' } }, { op: 'deleteQuestion', id: 'q9999' }]));
  assert.equal(JSON.stringify(kit), before, 'input kit not mutated by a failing batch');
  assert.throws(() => applyOps(kit, [{ op: 'updateQuestion', id: 'q1', patch: { difficulty: 9 } }]));
});
