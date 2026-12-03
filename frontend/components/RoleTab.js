'use client';
import { useState } from 'react';
import { EditableText } from '@/components/ui';

export default function RoleTab({ kit, send }) {
  const [text, setText] = useState('');
  const reqs = kit.role.requirements; const covered = new Set(kit.questions.flatMap((q) => q.requirement_ids));
  return (
    <div className="grid gap-4">
      <div className="card"><h2 className="text-lg font-semibold">{kit.role.title || 'Role'}</h2><p className="text-sm text-slate-600">{kit.role.seniority !== 'unspecified' && `${kit.role.seniority} · `}{kit.source.location}</p>
        {kit.role.responsibilities.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm">{kit.role.responsibilities.map((r) => <li key={r}>{r}</li>)}</ul>}</div>
      <section aria-labelledby="reqs" className="grid gap-2"><h2 id="reqs" className="text-lg font-semibold">Requirements <span className="text-sm font-normal text-slate-500">({reqs.length}) — only what the posting states</span></h2>
        {reqs.length === 0 && <p className="text-sm text-slate-600">No requirements could be extracted from this description.</p>}
        <ul className="grid gap-2">{reqs.map((r) => (
          <li key={r.id} className="card flex flex-wrap items-center gap-2 !p-3">
            <span className="chip bg-slate-100 font-mono">{r.id}</span>
            <div className="min-w-48 flex-1"><EditableText label={`requirement ${r.id}`} value={r.text} onCommit={(v) => send({ op: 'updateRequirement', id: r.id, patch: { text: v } })} /></div>
            <select aria-label={`Priority of ${r.id}`} className="input !w-auto" value={r.priority} onChange={(e) => send({ op: 'updateRequirement', id: r.id, patch: { priority: e.target.value } })}><option value="must">must</option><option value="nice">nice</option></select>
            <span className="chip bg-slate-100 text-slate-600">{r.kind}</span>
            <span className={`chip ${covered.has(r.id) ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{covered.has(r.id) ? 'covered' : 'no question'}</span>
            <button className="btn-danger" aria-label={`Delete requirement ${r.id}`} onClick={() => window.confirm('Delete this requirement? Questions keep existing but lose the link.') && send({ op: 'deleteRequirement', id: r.id }, { optimistic: false })}>Delete</button>
          </li>))}</ul>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { send({ op: 'addRequirement', requirement: { text: text.trim(), priority: 'must', kind: 'technical' } }, { optimistic: false }); setText(''); } }}>
          <input className="input" aria-label="Add a requirement" placeholder="Add a requirement you want covered" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn-ghost">Add</button></form>
      </section>
    </div>
  );
}
