import test from 'node:test';
import assert from 'node:assert/strict';
import { recordReview, orderSession, practiceStats, weakSpots } from '../src/practice/session.js';
import { createLlm, RateBudget, extractJson } from '../src/llm/client.js';

const cards = ['f1', 'f2', 'f3', 'f4'].map((id, i) => ({ id, front: id, back: '', requirement_ids: [i < 2 ? 'r1' : 'r2'] }));
const t0 = new Date('2026-01-01T00:00:00Z');

test('low confidence resets the card and brings it straight back; high confidence spaces it out', () => {
  let p = recordReview({}, 'f1', 1, t0); assert.equal(p.f1.interval, 0);
  p = recordReview(p, 'f2', 5, t0); assert.equal(p.f2.interval, 1);
  p = recordReview(p, 'f2', 5, new Date(+t0 + 864e5)); assert.equal(p.f2.interval, 4);
  p = recordReview(p, 'f2', 4, new Date(+t0 + 5 * 864e5)); assert.ok(p.f2.interval >= 5);
});
test('next session: due cards least-confident first, then unseen, then not-yet-due', () => {
  let p = {}; p = recordReview(p, 'f1', 2, t0); p = recordReview(p, 'f2', 1, t0); p = recordReview(p, 'f3', 5, t0);
  const now = new Date(+t0 + 3600e3);
  assert.deepEqual(orderSession(cards, p, now).map((c) => c.id), ['f2', 'f1', 'f4', 'f3']);
  assert.deepEqual(practiceStats(cards, p, now), { total: 4, covered: 3, uncovered: 1, due_now: 3, by_confidence: { 1: 1, 2: 1, 3: 0, 4: 0, 5: 1 } });
});
test('weak-spot radar rolls card confidence up to job requirements', () => {
  let p = recordReview({}, 'f1', 1, t0); p = recordReview(p, 'f3', 5, t0);
  const kit = { role: { requirements: [{ id: 'r1', text: 'React', priority: 'must' }, { id: 'r2', text: 'SQL', priority: 'must' }] }, flashcards: cards };
  const w = weakSpots(kit, p); assert.equal(w[0].requirement_id, 'r1'); assert.equal(w[0].avg_confidence, 1); assert.equal(w[1].avg_confidence, 5);
});

test('extractJson tolerates fences and chatter, rejects truncation', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a": {"b": "}"}}\n```'), { a: { b: '}' } });
  assert.throws(() => extractJson('{"a": [1,2'), /unterminated/);
});
test('rate budget waits instead of exceeding tokens-per-minute', async () => {
  let now = 0; const slept = [];
  const b = new RateBudget({ tpm: 1000, rpm: 100, now: () => now, sleepFn: async (ms) => { slept.push(ms); now += ms; } });
  await b.acquire(600); await b.acquire(300); assert.equal(slept.length, 0);
  await b.acquire(600); assert.ok(slept.length >= 1 && now >= 59_000, 'had to wait for the window to clear');
});

function fakeFetch(responses) {
  const calls = []; return { calls, fn: async (url, init) => { calls.push(JSON.parse(init.body)); const r = responses.shift(); if (r instanceof Error) throw r; return r; } };
}
const ok = (content) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }), text: async () => '' });
const status = (s, headers = {}, body = '') => ({ ok: false, status: s, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, text: async () => body });

test('LLM client: 429 honours Retry-After, then succeeds; provider flaps are survived', async () => {
  const f = fakeFetch([status(429, { 'retry-after': '2' }), status(503), ok('{"x":1}')]); const sleeps = [];
  const llm = createLlm({ apiKey: 'k', baseUrl: 'http://x', model: 'm', fastModel: 'm', maxRetries: 5, fetch: f.fn, sleep: async (ms) => sleeps.push(ms), budget: new RateBudget({ tpm: 1e6, rpm: 1e6 }) });
  assert.deepEqual(await llm.json({ task: 't', system: 's', user: 'u' }), { x: 1 });
  assert.equal(f.calls.length, 3); assert.ok(sleeps[0] >= 2000 && sleeps[0] < 3000);
});
test('LLM client: invalid JSON triggers a repair round, then gives up with a structured error', async () => {
  const mk = (resp) => { const f = fakeFetch(resp); return { f, llm: createLlm({ apiKey: 'k', baseUrl: 'http://x', model: 'm', fastModel: 'm', maxRetries: 1, fetch: f.fn, sleep: async () => {}, budget: new RateBudget({ tpm: 1e6, rpm: 1e6 }) }) }; };
  const a = mk([ok('not json at all'), ok('{"fixed":true}')]); assert.deepEqual(await a.llm.json({ task: 't', system: 's', user: 'u' }), { fixed: true });
  assert.match(a.f.calls[1].messages.at(-1).content, /rejected/);
  const b = mk([ok('nope'), ok('{"a":'), ok('still no')]); await assert.rejects(b.llm.json({ task: 't', system: 's', user: 'u' }), (e) => e.code === 'LLM_INVALID_OUTPUT');
  const c = mk([status(401)]); await assert.rejects(c.llm.json({ task: 't', system: 's', user: 'u' }), (e) => e.code === 'LLM_AUTH');
  const d = createLlm({ apiKey: '', baseUrl: 'http://x', model: 'm' }); await assert.rejects(d.json({ task: 't', system: 's', user: 'u' }), (e) => e.code === 'LLM_NOT_CONFIGURED');
});
