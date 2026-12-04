'use client';
/** The "evidence board": every requirement as a tag, stamped when a question covers it, plus what the second pass fixed. */
export default function CoverageBoard({ kit }) {
  const reqs = kit.role.requirements; const covered = new Set(kit.questions.flatMap((q) => q.requirement_ids));
  const must = reqs.filter((r) => r.priority === 'must'); const mustOk = must.filter((r) => covered.has(r.id)).length;
  const first = kit.coverage.history?.[0]?.uncovered?.length ?? 0; const fb = kit.coverage.fallback_requirement_ids?.length ?? 0;
  const total = kit.schedule.days.reduce((a, d) => a + d.minutes, 0);
  const stats = [['Days', kit.schedule.days_available], ['Questions', kit.questions.length], ['Cards', kit.flashcards.length], ['Minutes', total]];
  return (
    <section aria-label="Coverage overview" className="card grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="eyebrow">Evidence board</p><p className="font-display text-xl">{must.length ? <>{mustOk}/{must.length} must-haves covered</> : 'No must-haves extracted'}</p></div>
        <dl className="flex gap-5">{stats.map(([k, v]) => <div key={k}><dt className="font-mono text-[10px] uppercase tracking-widest text-stone-500">{k}</dt><dd className="font-display text-xl leading-none">{v}</dd></div>)}</dl>
      </div>
      {reqs.length > 0 && <ul className="flex flex-wrap gap-1.5">{reqs.map((r) => { const ok = covered.has(r.id); return (
        <li key={r.id} title={`${r.priority === 'must' ? 'Must-have' : 'Nice-to-have'} · ${ok ? 'has questions' : 'NO question'}`} className={`flex max-w-[16rem] items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${r.priority === 'must' ? 'border-ink bg-white font-semibold' : 'border-dashed border-stone-400 bg-transparent text-stone-700'} ${ok ? '' : 'border-red-500 text-red-700'}`}>
          <span className={ok ? 'text-emerald-600' : 'text-red-600'} aria-hidden>{ok ? '✓' : '✕'}</span><span className="truncate">{r.text}</span><span className="sr-only">{ok ? 'covered' : 'not covered'}</span></li>); })}</ul>}
      {(first > 0 || fb > 0) && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700"><strong>Second pass:</strong> the first draft left {first} requirement{first === 1 ? '' : 's'} without a question. {fb ? `${fb} still needed a template question after ${kit.coverage.passes} checks.` : `Closed after ${kit.coverage.passes} coverage checks.`}</p>}
    </section>
  );
}