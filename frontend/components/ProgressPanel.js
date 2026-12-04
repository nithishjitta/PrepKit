'use client';
import { Banner } from '@/components/ui';
const FIXED = ['extract_requirements', 'crawl_company', 'find_discussion', 'analyze_hiring', 'write_brief', 'questions', 'coverage_check', 'build_schedule', 'validate'];
const LABEL = { extract_requirements: 'Reading the job description', crawl_company: 'Crawling the company site', find_discussion: 'Searching public discussion', analyze_hiring: 'Understanding how they hire', write_brief: 'Writing the company brief', coverage_check: 'Checking coverage · second pass', build_schedule: 'Building your schedule', validate: 'Validating the kit' };
const label = (s) => LABEL[s] || (s.startsWith('questions:') ? `Writing ${s.split(':')[1]} questions` : s);

export default function ProgressPanel({ data, onRetry }) {
  const failed = data.status === 'failed'; const done = new Map(data.progress.map((p) => [p.step, p]));
  const rows = [];
  for (const s of FIXED) {
    if (s === 'questions') { const qs = data.progress.filter((p) => p.step.startsWith('questions:')); if (qs.length) rows.push(...qs); else rows.push({ step: 'questions:…', status: 'pending', detail: '' }); } else rows.push(done.get(s) || { step: s, status: 'pending', detail: '' });
  }
  const finished = rows.filter((r) => r.status === 'done' || r.status === 'skipped').length;
  return (
    <section className="card grid gap-4" aria-live="polite" aria-label="Generation progress">
      <div className="flex items-end justify-between gap-3"><div><p className="eyebrow">{failed ? 'Investigation halted' : 'Investigation in progress'}</p><h2 className="text-2xl">{failed ? 'Generation failed' : 'Building your kit…'}</h2></div><span className="font-mono text-sm text-stone-500">{finished}/{rows.length}</span></div>
      <div className="h-1.5 overflow-hidden rounded bg-stone-200" role="progressbar" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={finished}><div className={`h-full transition-all duration-500 ${failed ? 'bg-red-500' : 'bg-brand-600'}`} style={{ width: `${(finished / rows.length) * 100}%` }} /></div>
      {failed && <Banner kind="error" action={<button className="btn-ghost" onClick={onRetry}>Retry</button>}><strong>{data.error?.code}</strong> — {data.error?.message}</Banner>}
      {!failed && <p className="text-sm text-stone-600">Usually 30–90 seconds. You can leave — it keeps running and will be waiting on your dashboard.</p>}
      <ol className="relative grid gap-0.5 border-l border-stone-300 pl-5">
        {rows.map((r) => { const run = r.status === 'running'; const tone = r.status === 'done' ? 'bg-emerald-600' : r.status === 'failed' ? 'bg-red-600' : r.status === 'skipped' ? 'bg-amber-500' : run ? 'bg-brand-600 animate-ring' : 'bg-stone-300';
          return (<li key={r.step} className={`relative py-1.5 text-sm ${r.status === 'pending' ? 'text-stone-400' : ''}`}><span aria-hidden className={`absolute -left-[26px] top-3 h-2.5 w-2.5 rounded-full ${tone}`} />
            <span className="font-semibold">{label(r.step)}</span>{r.detail && <span className="block font-mono text-xs text-stone-500">{r.status === 'skipped' ? `skipped — ${r.detail}` : r.detail}</span>}</li>); })}
      </ol>
    </section>
  );
}