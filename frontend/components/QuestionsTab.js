'use client';
import { useState } from 'react';
import { EditableText, OriginChip, Empty } from '@/components/ui';
import SectionHeader from '@/components/SectionHeader';

const CATS = ['technical', 'behavioural', 'system-design', 'company-fit'];
const TITLE = { technical: 'Technical', behavioural: 'Behavioural', 'system-design': 'System design', 'company-fit': 'Company fit' };

function QuestionCard({ q, index, count, kit, send }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="card grid gap-2" data-testid={`question-${q.id}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="chip bg-slate-100 font-mono">{q.id}</span><OriginChip item={q} />
        {q.pinned && <span className="chip bg-violet-100 text-violet-800">pinned</span>}
        {q.requirement_ids.map((id) => <span key={id} className="chip bg-brand-50 text-brand-700" title={kit.role.requirements.find((r) => r.id === id)?.text}>{id}</span>)}
        <label className="ml-auto flex items-center gap-1">Difficulty
          <select aria-label={`Difficulty of ${q.id}`} className="rounded border border-slate-300 px-1 py-0.5" value={q.difficulty} onChange={(e) => send({ op: 'updateQuestion', id: q.id, patch: { difficulty: Number(e.target.value) } })}><option value={1}>1 · basic</option><option value={2}>2 · working</option><option value={3}>3 · deep</option></select></label>
      </div>
      <EditableText multiline label={`question ${q.id}`} className="font-medium" value={q.prompt} onCommit={(v) => send({ op: 'updateQuestion', id: q.id, patch: { prompt: v } })} />
      <button className="w-fit text-sm text-brand-700 underline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} answer outline</button>
      {open && <EditableText multiline label={`answer outline ${q.id}`} className="text-sm text-slate-700" value={q.answer_outline} placeholder="Add an answer outline" onCommit={(v) => send({ op: 'updateQuestion', id: q.id, patch: { answer_outline: v } })} />}
      <div className="no-print flex flex-wrap items-center gap-1.5 border-t pt-2">
        <button className="btn-ghost" disabled={index === 0} aria-label={`Move ${q.id} up`} onClick={() => send({ op: 'moveQuestion', id: q.id, category: q.category, index: index - 1 })}>↑</button>
        <button className="btn-ghost" disabled={index === count - 1} aria-label={`Move ${q.id} down`} onClick={() => send({ op: 'moveQuestion', id: q.id, category: q.category, index: index + 1 })}>↓</button>
        <label className="text-sm">Move to <select aria-label={`Move ${q.id} to category`} className="rounded border border-slate-300 px-1 py-1" value={q.category} onChange={(e) => send({ op: 'moveQuestion', id: q.id, category: e.target.value, index: 9999 })}>{CATS.map((c) => <option key={c} value={c}>{TITLE[c]}</option>)}</select></label>
        <button className="btn-ghost" aria-pressed={q.pinned} onClick={() => send({ op: 'pin', kind: 'question', id: q.id, pinned: !q.pinned })}>{q.pinned ? 'Unpin' : 'Pin'}</button>
        <button className="btn-danger ml-auto" aria-label={`Delete ${q.id}`} onClick={() => send({ op: 'deleteQuestion', id: q.id }, { optimistic: true })}>Delete</button>
      </div>
    </li>
  );
}

export default function QuestionsTab({ kit, regen, send, regenerate }) {
  const [adding, setAdding] = useState(null); const [draft, setDraft] = useState('');
  const present = CATS.filter((c) => kit.questions.some((q) => q.category === c) || regen[`questions-${c}`]);
  const empty = kit.questions.length === 0;
  return (
    <div className="grid gap-6">
      {empty && <Empty title="No questions in this kit">{kit.source.thin_jd ? 'The job description was too thin to build questions from — nothing was invented. Add your own below or paste a fuller description.' : 'Add your own, or regenerate a category.'}</Empty>}
      {(empty ? ['technical'] : CATS).map((cat) => {
        if (!empty && !present.includes(cat) && cat !== adding) return (<div key={cat} className="no-print"><button className="text-sm text-brand-700 underline" onClick={() => setAdding(cat)}>+ Add a {TITLE[cat].toLowerCase()} question</button></div>);
        const qs = kit.questions.filter((q) => q.category === cat);
        const protectedN = qs.filter((q) => q.origin === 'user' || q.edited || q.pinned).length;
        return (
          <section key={cat} aria-labelledby={`cat-${cat}`} className="grid gap-3">
            <SectionHeader title={TITLE[cat]} sub={`${qs.length} question(s)${protectedN ? ` · ${protectedN} protected from regeneration` : ''}`} regen={regen[`questions-${cat}`]} label="Regenerate this category" onRegenerate={() => regenerate('category', cat)} />
            <ul className="grid gap-3">{qs.map((q, i) => <QuestionCard key={q.id} q={q} index={i} count={qs.length} kit={kit} send={send} />)}</ul>
            {adding === cat ? (
              <form className="card grid gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { send({ op: 'addQuestion', category: cat, question: { prompt: draft.trim(), requirement_ids: [] } }, { optimistic: false }); setDraft(''); setAdding(null); } }}>
                <label className="grid gap-1 text-sm font-medium">Your question<textarea autoFocus className="input" value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
                <div className="flex gap-2"><button className="btn-primary">Add question</button><button type="button" className="btn-ghost" onClick={() => setAdding(null)}>Cancel</button></div></form>
            ) : <button className="btn-ghost no-print w-fit" onClick={() => { setAdding(cat); setDraft(''); }}>+ Add question</button>}
          </section>);
      })}
    </div>
  );
}
