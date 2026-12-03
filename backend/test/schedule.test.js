import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateSchedule, scheduleViolations } from '../src/schedule/allocate.js';

const reqs = [
  { id: 'r1', text: 'Node.js', priority: 'must', kind: 'technical' },
  { id: 'r2', text: 'PostgreSQL', priority: 'must', kind: 'technical' },
  { id: 'r3', text: 'Kubernetes', priority: 'nice', kind: 'technical' },
  { id: 'r4', text: 'Mentoring', priority: 'must', kind: 'behavioural' },
];
const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, requirement_ids: [reqs[i % 4].id], category: 'technical', prompt: 'p', answer_outline: '', difficulty: (i % 3) + 1 }));

for (const days of [1, 2, 3, 5, 14, 60]) {
  test(`schedule spans exactly ${days} day(s) and satisfies all invariants`, () => {
    const questions = mk(12);
    const s = allocateSchedule({ questions, requirements: reqs, daysAvailable: days });
    assert.equal(s.days.length, days); assert.equal(s.days_available, days);
    assert.deepEqual(scheduleViolations({ schedule: s, questions, requirements: reqs, daysRequested: days }), []);
    assert.ok(s.days.every((d) => Number.isInteger(d.minutes) && d.minutes > 0));
    const scheduled = new Set(s.days.flatMap((d) => d.question_ids));
    assert.equal(scheduled.size, questions.length, 'every question is scheduled at least once');
  });
}

test('harder / must-have material lands earlier, final day is review only', () => {
  const questions = mk(12);
  const s = allocateSchedule({ questions, requirements: reqs, daysAvailable: 5 });
  const firstSeen = new Map();
  s.days.forEach((d) => d.question_ids.forEach((id) => !firstSeen.has(id) && firstSeen.set(id, d.day)));
  const q = (id) => questions.find((x) => x.id === id);
  const hard = questions.filter((x) => x.difficulty === 3 && x.requirement_ids[0] !== 'r3');
  const easyNice = questions.filter((x) => x.difficulty === 1 && x.requirement_ids[0] === 'r3');
  const avg = (xs) => xs.reduce((a, x) => a + firstSeen.get(x.id), 0) / xs.length;
  if (easyNice.length) assert.ok(avg(hard) <= avg(easyNice));
  const last = s.days[4];
  assert.match(last.focus, /^Final review/);
  const newBefore = new Set(s.days.slice(0, 4).flatMap((d) => d.question_ids));
  assert.ok(last.question_ids.every((id) => newBefore.has(id)), 'nothing new on the last day');
  assert.ok(q);
});

test('60 days with 12 questions produces spaced-review days rather than empty days', () => {
  const s = allocateSchedule({ questions: mk(12), requirements: reqs, daysAvailable: 60 });
  assert.ok(s.days.slice(12).every((d) => d.question_ids.length > 0 && /review/i.test(d.focus)));
});

test('no questions → honest empty schedule with the requested length', () => {
  const s = allocateSchedule({ questions: [], requirements: [], daysAvailable: 3 });
  assert.equal(s.days.length, 3); assert.ok(s.days.every((d) => d.minutes === 0 && d.question_ids.length === 0));
});

test('violations are detected', () => {
  const questions = mk(4);
  const s = allocateSchedule({ questions, requirements: reqs, daysAvailable: 2 });
  s.days[0].question_ids.push('q99'); s.days.pop();
  const v = scheduleViolations({ schedule: s, questions, requirements: reqs, daysRequested: 2 });
  assert.ok(v.some((x) => /expected 2/.test(x))); assert.ok(v.some((x) => /unknown question q99/.test(x)));
});
