import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCoverage } from '../src/kit/coverage.js';
import { validateKit } from '../src/kit/validate.js';
import { allocateSchedule } from '../src/schedule/allocate.js';
import { ensureCoverage } from '../src/generation/coverage-loop.js';
import { createMockLlm } from '../src/llm/mock.js';

const reqs = [{ id: 'r1', text: 'React', priority: 'must', kind: 'technical' }, { id: 'r2', text: 'Mentoring', priority: 'must', kind: 'behavioural' }, { id: 'r3', text: 'Go', priority: 'nice', kind: 'technical' }];
const q = (id, ids, category = 'technical') => ({ id, requirement_ids: ids, category, prompt: 'prompt text', answer_outline: 'x', difficulty: 2 });

test('coverage is computed by code from requirement_ids', () => {
  const c = checkCoverage(reqs, [q('q1', ['r1']), q('q2', ['r99'])]);
  assert.deepEqual(c.uncovered_requirement_ids, ['r2', 'r3']); assert.deepEqual(c.uncovered_must_ids, ['r2']);
});

function baseKit() {
  const questions = [q('q1', ['r1']), q('q2', ['r2'], 'behavioural'), q('q3', ['r3'])];
  return {
    source: { company: 'A', company_url: 'u', role: 'r', location: '', jd_chars: 10, researched_at: 'now', pages_used: [] },
    company_brief: { summary: '', what_they_do: '', sources: [] },
    role: { title: 't', seniority: 's', responsibilities: [], requirements: structuredClone(reqs) },
    questions, flashcards: [{ id: 'f1', front: 'a', back: 'b', requirement_ids: ['r1'] }],
    schedule: allocateSchedule({ questions, requirements: reqs, daysAvailable: 3 }), coverage: { uncovered_requirement_ids: [], passes: 1 },
  };
}
test('a good kit validates', () => assert.deepEqual(validateKit(baseKit(), { daysRequested: 3 }), { ok: true, errors: [] }));
test('dangling references, bad difficulty and wrong day count are rejected', () => {
  const k = baseKit(); k.questions[0].requirement_ids = ['r42']; k.schedule.days.pop();
  const v = validateKit(k, { daysRequested: 3 }); assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /unknown requirement r42/.test(e))); assert.ok(v.errors.some((e) => /expected 3/.test(e)));
  const bad = baseKit(); bad.questions[1].difficulty = 5; assert.equal(validateKit(bad, { daysRequested: 3 }).ok, false);
});
test('float minutes are rejected', () => { const k = baseKit(); k.schedule.days[0].minutes = 12.5; assert.equal(validateKit(k, { daysRequested: 3 }).ok, false); });
test('missing required fields are rejected', () => { const k = baseKit(); delete k.coverage; assert.equal(validateKit(k).ok, false); });

test('second pass closes gaps via the model; stubborn gaps get a labelled template (never uncovered)', async () => {
  const kit = baseKit(); kit.questions = [q('q1', ['r1'])]; kit.counters = { q: 1, f: 1, r: 3 }; kit.role.responsibilities = [];
  const llm = createMockLlm({ dropFirstPassGap: false });
  await ensureCoverage({ llm, kit, hiring: { found: false, stages: [] }, briefSummary: '' });
  assert.deepEqual(kit.coverage.uncovered_requirement_ids, []); assert.ok(kit.coverage.passes >= 2);
  const stubborn = baseKit(); stubborn.questions = []; stubborn.counters = { q: 0, f: 1, r: 3 };
  await ensureCoverage({ llm: { json: async () => ({ questions: [] }) }, kit: stubborn, hiring: { found: false, stages: [] }, briefSummary: '' });
  assert.deepEqual(stubborn.coverage.uncovered_requirement_ids, []);
  assert.equal(stubborn.questions.length, 3); assert.ok(stubborn.questions.every((x) => x.origin === 'fallback'));
  assert.equal(stubborn.coverage.passes, 4, '1 initial + 2 gap passes + 1 final check');
});
