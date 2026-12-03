'use client';
import { EditableText, Banner } from '@/components/ui';
import SectionHeader from '@/components/SectionHeader';

export default function BriefTab({ kit, regen, send, regenerate }) {
  const b = kit.company_brief; const ip = kit.interview_process;
  return (
    <div className="grid gap-4">
      <SectionHeader title="Company brief" sub={b.edited ? 'You edited this brief. Regenerating asks before replacing it.' : undefined} regen={regen.brief} onRegenerate={() => regenerate('brief')} />
      {!b.grounded && <Banner kind="warning">No company research is behind this brief. It is deliberately short rather than guessed.</Banner>}
      <div className="card grid gap-3">
        <div><h3 className="text-sm font-semibold text-slate-500">Summary</h3><EditableText multiline label="brief summary" value={b.summary} onCommit={(v) => send({ op: 'updateBrief', patch: { summary: v } })} /></div>
        {(b.what_they_do || b.grounded) && <div><h3 className="text-sm font-semibold text-slate-500">What they do</h3><EditableText multiline label="what they do" value={b.what_they_do} onCommit={(v) => send({ op: 'updateBrief', patch: { what_they_do: v } })} /></div>}
        {b.sources?.length > 0 && <div><h3 className="text-sm font-semibold text-slate-500">Sources</h3><ul className="text-sm">{b.sources.map((s) => <li key={s}><a className="text-brand-700 underline break-all" href={s} target="_blank" rel="noreferrer noopener">{s}</a></li>)}</ul></div>}
      </div>
      <div className="card grid gap-2"><h3 className="font-semibold">Interview process</h3>
        {ip?.found ? (<><p className="text-sm">{ip.summary}</p><ol className="grid gap-1 text-sm">{ip.stages.map((s, i) => <li key={i}><span className="chip bg-brand-100 text-brand-700">{s.type}</span> <strong>{s.name}</strong> <span className="text-slate-600">{s.detail}</span></li>)}</ol><p className="text-xs text-slate-500">Questions below were shaped around these stages.</p></>)
          : <p className="text-sm text-slate-600">No published description of their hiring process was found, so no process-specific questions were added.</p>}
      </div>
      <details className="card text-sm"><summary className="cursor-pointer font-semibold">Research report ({kit.research?.pages?.length || 0} pages read, {kit.research?.skipped?.length || 0} skipped)</summary>
        <ul className="mt-2 grid gap-1">{kit.research?.pages?.map((p) => <li key={p.url}>✓ <span className="chip bg-slate-100">{p.kind}</span> <a className="text-brand-700 underline break-all" href={p.url} target="_blank" rel="noreferrer noopener">{p.title || p.url}</a></li>)}
          {kit.research?.skipped?.map((p) => <li key={p.url} className="text-amber-800">✕ {p.url} — {p.reason}</li>)}
          <li className="text-slate-600">Public discussion: {kit.research?.discussion?.found ? `${kit.research.discussion.count} relevant comment(s) (anecdotal)` : kit.research?.discussion?.reason || 'none found'}</li></ul>
      </details>
    </div>
  );
}
