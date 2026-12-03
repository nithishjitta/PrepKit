/** Optimistic mirrors of the server's ops: only what's needed to make the UI feel instant. The server response is canonical. */
const touch = (list, id, fn) => list.map((x) => (x.id === id ? fn(x) : x));
export function applyLocal(kit, op) {
  const k = structuredClone(kit);
  switch (op.op) {
    case 'updateBrief': Object.assign(k.company_brief, op.patch, { edited: true }); break;
    case 'updateQuestion': k.questions = touch(k.questions, op.id, (q) => ({ ...q, ...op.patch, edited: true })); break;
    case 'updateFlashcard': k.flashcards = touch(k.flashcards, op.id, (f) => ({ ...f, ...op.patch, edited: true })); break;
    case 'deleteQuestion': k.questions = k.questions.filter((q) => q.id !== op.id); break;
    case 'deleteFlashcard': k.flashcards = k.flashcards.filter((f) => f.id !== op.id); break;
    case 'pin': { const key = op.kind === 'question' ? 'questions' : 'flashcards'; k[key] = touch(k[key], op.id, (x) => ({ ...x, pinned: op.pinned })); break; }
    case 'updateRequirement': k.role.requirements = touch(k.role.requirements, op.id, (r) => ({ ...r, ...op.patch })); break;
    case 'updateDay': k.schedule.days = k.schedule.days.map((d) => (d.day === op.day ? { ...d, ...op.patch } : d)); break;
    case 'moveQuestion': {
      const q = k.questions.find((x) => x.id === op.id); if (!q) break;
      if (q.category !== op.category) { q.category = op.category; q.pinned = true; }
      const rest = k.questions.filter((x) => x.id !== op.id); const inCat = rest.map((x, i) => ({ x, i })).filter((e) => e.x.category === op.category);
      const at = op.index < inCat.length ? inCat[op.index].i : inCat.length ? inCat[inCat.length - 1].i + 1 : rest.length; rest.splice(at, 0, q); k.questions = rest; break;
    }
    case 'moveFlashcard': { const i = k.flashcards.findIndex((f) => f.id === op.id); if (i < 0) break; const [f] = k.flashcards.splice(i, 1); k.flashcards.splice(Math.min(op.index, k.flashcards.length), 0, f); break; }
    default: break; // adds need server ids: no optimism
  }
  return k;
}
