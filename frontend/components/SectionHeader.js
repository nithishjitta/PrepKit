'use client';
import { Spinner } from '@/components/ui';
export default function SectionHeader({ title, sub, regen, onRegenerate, label = 'Regenerate' }) {
  const running = regen?.status === 'running';
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="text-lg font-semibold">{title}</h2>{sub && <p className="text-sm text-slate-600">{sub}</p>}{regen?.status === 'failed' && <p role="alert" className="text-sm text-red-700">Regeneration failed: {regen.error?.message} Your content is unchanged.</p>}</div>
      {onRegenerate && <button className="btn-ghost no-print" disabled={running} onClick={onRegenerate}>{running ? <><Spinner /> Regenerating…</> : label}</button>}
    </div>
  );
}
