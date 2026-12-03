import test from 'node:test';
import assert from 'node:assert/strict';
import { inferPriority, isGrounded, normalizeRequirements } from '../src/extraction/requirements.js';
import { JD_SENIOR } from './fixtures/cases.js';

test('priority comes from how the posting words it (heading context)', () => {
  assert.equal(inferPriority(JD_SENIOR, '5+ years building backend services with Node.js'), 'must');
  assert.equal(inferPriority(JD_SENIOR, 'Experience with Kubernetes'), 'nice');
  assert.equal(inferPriority(JD_SENIOR, 'Familiarity with fintech compliance'), 'nice');
});
test('inline cues beat the model label', () => {
  const jd = 'We need:\n- Python\n- Rust is a plus\n';
  assert.equal(inferPriority(jd, 'Rust is a plus'), 'nice');
});
test('invented requirements are dropped (grounding)', () => {
  assert.equal(isGrounded(JD_SENIOR, 'Experience designing distributed systems'), true);
  assert.equal(isGrounded(JD_SENIOR, 'Ten years of Haskell and quantum computing'), false);
  const raw = { requirements: [
    { text: 'Node.js', evidence: 'building backend services with Node.js', kind: 'technical', priority: 'must' },
    { text: 'Haskell', evidence: 'Expert in Haskell category theory', kind: 'technical', priority: 'must' },
    { text: 'Node.js backend', evidence: 'building backend services with Node.js', kind: 'technical', priority: 'must' },
  ] };
  const { requirements, dropped } = normalizeRequirements(JD_SENIOR, raw);
  assert.equal(requirements.length, 1); assert.deepEqual(dropped, ['Haskell']); assert.equal(requirements[0].id, 'r1');
});
