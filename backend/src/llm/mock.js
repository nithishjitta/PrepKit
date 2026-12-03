/**
 * Deterministic offline LLM used by tests and by LLM_PROVIDER=mock. Same interface as createLlm().json().
 * It deliberately skips one requirement on the first technical pass so the second-pass gap loop is exercised.
 */
export function createMockLlm({ dropFirstPassGap = true } = {}) {
  const calls = [];
  return {
    calls,
    async json({ task, input }) {
      calls.push({ task, input });
      switch (task) {
        case 'extract_requirements': {
          const lines = String(input.jd).split('\n').map((l) => l.trim());
          let nice = false; const reqs = [];
          for (const l of lines) {
            if (/:$/.test(l)) nice = /nice|bonus|plus|preferred/i.test(l);
            const m = l.match(/^[-•*]\s+(.*)$/);
            if (m) reqs.push({
              text: m[1].replace(/\.$/, ''), evidence: m[1],
              kind: /mentor|communicat|collaborat|lead|team/i.test(m[1]) ? 'behavioural' : /fintech|healthcare|domain/i.test(m[1]) ? 'domain' : 'technical',
              priority: nice || /bonus|nice to have|preferred/i.test(m[1]) ? 'nice' : 'must',
            });
          }
          const title = lines.find(Boolean) || 'Engineer';
          return { company: null, role_title: title, seniority: /senior/i.test(title) ? 'senior' : 'unspecified', location: (String(input.jd).match(/location:\s*(.+)/i) || [])[1] || '', responsibilities: [], requirements: reqs };
        }
        case 'hiring_process': {
          const text = input.pages.map((p) => p.text).join(' ');
          const stages = [];
          if (/take-home/i.test(text)) stages.push({ name: 'Take-home project', type: 'take-home', detail: 'Mentioned on company page' });
          if (/system design/i.test(text)) stages.push({ name: 'System design round', type: 'system-design', detail: 'Mentioned on company page' });
          return { found: stages.length > 0, summary: stages.length ? `Process mentions: ${stages.map((s) => s.name).join(', ')}.` : '', stages, source: stages.length ? 'company-pages' : 'none' };
        }
        case 'company_brief':
          return { summary: input.pages[0]?.text.slice(0, 220) || '', what_they_do: input.pages[0]?.text.slice(0, 140) || '' };
        case 'questions': {
          let reqs = input.requirements;
          if (dropFirstPassGap && input.mode === 'first' && input.category === 'technical' && reqs.length > 1) reqs = reqs.slice(0, -1);
          return {
            questions: reqs.flatMap((r) => Array.from({ length: r.priority === 'must' ? input.perReq : 1 }, (_, i) => ({
              requirement_ids: [r.id], difficulty: ((i + r.text.length) % 3) + 1,
              prompt: `[${input.category}] ${r.text} — question ${i + 1}${input.hiring?.found ? ' (process-aware)' : ''}`,
              answer_outline: `Cover fundamentals; give an example; discuss trade-offs of ${r.text}.`,
              flashcard: { front: `Key idea: ${r.text}?`, back: `Summarise ${r.text} in two sentences.` },
            }))),
          };
        }
        default: throw new Error(`mock: unknown task ${task}`);
      }
    },
  };
}
