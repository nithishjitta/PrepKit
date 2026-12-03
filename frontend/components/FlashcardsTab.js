'use client';
import { useState } from 'react';
import { EditableText, OriginChip, Empty } from '@/components/ui';

export default function FlashcardsTab({ kit, send }) {
  const [front, setFront] = useState(''); const [back, setBack] = useState('');
  return (
    <div className="grid gap-4">
      <h2 className="text-lg font-semibold">Flashcards <span className="text-sm font-normal text-slate-500">({kit.flashcards.length})</span></h2>
      {kit.flashcards.length === 0 && <Empty title="No flashcards yet">Add your own below.</Empty>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {kit.flashcards.map((f, i) => (
          <li key={f.id} className="card grid gap-1">
            <div className="flex items-center gap-2 text-xs"><span className="chip bg-slate-100 font-mono">{f.id}</span><OriginChip item={f} />{f.pinned && <span className="chip bg-violet-100 text-violet-800">pinned</span>}</div>
            <EditableText label={`flashcard ${f.id} front`} className="font-medium" value={f.front} onCommit={(v) => send({ op: 'updateFlashcard', id: f.id, patch: { front: v } })} />
            <EditableText multiline label={`flashcard ${f.id} back`} className="text-sm text-slate-700" value={f.back} placeholder="Add the answer" onCommit={(v) => send({ op: 'updateFlashcard', id: f.id, patch: { back: v } })} />
            <div className="no-print mt-1 flex gap-1.5">
              <button className="btn-ghost" disabled={i === 0} aria-label={`Move ${f.id} up`} onClick={() => send({ op: 'moveFlashcard', id: f.id, index: i - 1 })}>↑</button>
              <button className="btn-ghost" disabled={i === kit.flashcards.length - 1} aria-label={`Move ${f.id} down`} onClick={() => send({ op: 'moveFlashcard', id: f.id, index: i + 1 })}>↓</button>
              <button className="btn-ghost" aria-pressed={f.pinned} onClick={() => send({ op: 'pin', kind: 'flashcard', id: f.id, pinned: !f.pinned })}>{f.pinned ? 'Unpin' : 'Pin'}</button>
              <button className="btn-danger ml-auto" aria-label={`Delete ${f.id}`} onClick={() => send({ op: 'deleteFlashcard', id: f.id })}>Delete</button>
            </div>
          </li>))}
      </ul>
      <form className="card grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); if (front.trim()) { send({ op: 'addFlashcard', card: { front: front.trim(), back: back.trim() } }, { optimistic: false }); setFront(''); setBack(''); } }}>
        <input className="input" aria-label="New flashcard front" placeholder="Front (prompt)" value={front} onChange={(e) => setFront(e.target.value)} />
        <input className="input" aria-label="New flashcard back" placeholder="Back (answer)" value={back} onChange={(e) => setBack(e.target.value)} />
        <button className="btn-primary">Add card</button></form>
    </div>
  );
}
