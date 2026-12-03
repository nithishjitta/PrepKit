'use client';
import { Spinner, Banner } from '@/components/ui';
const LABEL = { extract_requirements: 'Read the job description', crawl_company: 'Crawl the company site', find_discussion: 'Search public discussion', analyze_hiring: 'Understand the hiring process', write_brief: 'Write the company brief', coverage_check: 'Check coverage & second pass', build_schedule: 'Build the schedule', validate: 'Validate the kit' };
const label = (s) => LABEL[s] || (s.startsWith('questions:') ? `Write ${s.split(':')[1]} questions` : s);
const ICON = { done: '✓', skipped: '–', failed: '✕' };

export default function ProgressPanel({ data, onRetry }) {
  const failed = data.status === 'failed';
  return (
    <section className="card grid gap-3" aria-live="polite" aria-label="Generation progress">
      <div className="flex items-center gap-2"><h2 className="font-semibold">{failed ? 'Generation failed' : 'Building your kit…'}</h2>{!failed && <Spinner />}</div>
      {!failed && <p className="text-sm text-slate-600">This usually takes 30–90 seconds. You can leave this page — the kit keeps generating and will be in your dashboard.</p>}
      {failed && <Banner kind="error" action={<button className="btn-ghost" onClick={onRetry}>Retry</button>}><strong>{data.error?.code}</strong>: {data.error?.message}</Banner>}
      <ol className="grid gap-1.5 text-sm">
        {data.progress?.length === 0 && <li className="text-slate-500">Waiting in queue…</li>}
        {data.progress?.map((p) => (
          <li key={p.step} className="flex gap-2"><span aria-hidden className={`w-4 text-center ${p.status === 'done' ? 'text-emerald-600' : p.status === 'failed' ? 'text-red-600' : p.status === 'skipped' ? 'text-amber-600' : 'text-sky-600'}`}>{ICON[p.status] || '…'}</span>
            <span><span className="font-medium">{label(p.step)}</span> <span className="text-slate-500">— {p.status === 'skipped' ? `skipped (${p.detail})` : p.detail}</span></span></li>))}
      </ol>
    </section>
  );
}
