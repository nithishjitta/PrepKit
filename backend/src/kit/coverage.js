/** Deterministic coverage check — code, not the model, decides what is uncovered. */
export function checkCoverage(requirements, questions) {
  const ids = new Set(requirements.map((r) => r.id));
  const covered = new Set();
  for (const q of questions) for (const id of q.requirement_ids || []) if (ids.has(id)) covered.add(id);
  const uncovered = requirements.filter((r) => !covered.has(r.id));
  return {
    uncovered_requirement_ids: uncovered.map((r) => r.id),
    uncovered_must_ids: uncovered.filter((r) => r.priority === 'must').map((r) => r.id),
    uncovered,
  };
}
