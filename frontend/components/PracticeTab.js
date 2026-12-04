'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Banner, Empty, Spinner } from '@/components/ui';

const LABEL = { 1: 'Blank', 2: 'Shaky', 3: 'OK', 4: 'Good', 5: 'Nailed it' };

export default function PracticeTab({ kitId, kit }) {
  const [p, setP] = useState(null); const [queue, setQueue] = useState([]); const [i, setI] = useState(0); const [shown, setShown] = useState(false); const [error, setError] = useState(null); const [busy, setBusy] = useState(false);
  const cards = new Map(kit.flashcards.map((f) => [f.id, f]));
  const load = useCallback(async (restart = true) => { try { const r = await api(`/kits/${kitId}/practice`); setP(r); if (restart) { setQueue(r.order); setI(0); setShown(false); } } catch (e) { setError(e.message); } }, [kitId]);
  useEffect(() => { load(); }, [load]);

  const card = cards.get(queue[i]);
  const rate = useCallback(async (c) => {
    if (!card || busy) return; setBusy(true);
    try { const r = await api(`/kits/${kitId}/practice`, { method: 'POST', body: { card_id: card.id, confidence: c } }); setP(r); setI((n) => n + 1); setShown(false); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  }, [card, busy, kitId]);

  useEffect(() => {
    const h = (e) => { if (e.target.closest('input,textarea,select')) return; if (e.key === ' ' || e.key === 'Enter') { if (!shown && card) { e.preventDefault(); setShown(true); } } else if (shown && /^[1-5]$/.test(e.key)) rate(Number(e.key)); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [shown, card, rate]);

  if (!p) return error ? <Banner kind="error">{error}</Banner> : <div className="flex items-center gap-2 text-slate-500"><Spinner /> Loading…</div>;
  if (kit.flashcards.length === 0) return <Empty title="Nothing to practise yet">Add flashcards first.</Empty>;
  const st = p.stats; const done = i >= queue.length;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <section aria-label="Flashcard practice" className="grid content-start gap-3">
        {error && <Banner kind="error">{error}</Banner>}
        <div className="flex items-center justify-between text-sm text-slate-600"><span>Card {Math.min(i + 1, queue.length)} of {queue.length}</span><span>{st.covered}/{st.total} covered · {st.due_now} due</span></div>
        <div className="h-2 overflow-hidden rounded bg-slate-200" role="progressbar" aria-valuemin={0} aria-valuemax={st.total} aria-valuenow={st.covered}><div className="h-full bg-brand-600 transition-all duration-500" style={{ width: `${(st.covered / Math.max(1, st.total)) * 100}%` }} /></div>
        {done ? (
          <div className="card grid gap-3 text-center"><p className="text-lg font-semibold">Session complete 🎉</p><p className="text-sm text-slate-600">Cards you were least sure about come first next time.</p><button className="btn-primary mx-auto" onClick={() => load(true)}>Start next session</button></div>
        ) : (
          <div className="card grid min-h-72 content-between gap-5 !p-6">
            <div><p className="text-xs uppercase tracking-wide text-slate-500">Front</p><p className="font-display text-3xl leading-snug">{card.front}</p>
              {shown && <><p className="mt-6 border-t border-dashed border-stone-300 pt-4 text-xs uppercase tracking-wide text-stone-500">Answer</p><p className="whitespace-pre-wrap text-lg">{card.back || <em className="text-slate-400">No answer written — add one in the Flashcards tab.</em>}</p></>}</div>
            {!shown ? <button className="btn-primary" onClick={() => setShown(true)}>Reveal answer <kbd className="rounded bg-white/20 px-1 text-xs">space</kbd></button>
              : <div role="group" aria-label="How confident were you?"><p className="mb-1 text-sm text-slate-600">How confident were you?</p><div className="grid grid-cols-5 gap-1.5">{[1, 2, 3, 4, 5].map((c) => <button key={c} disabled={busy} className="btn-ghost flex-col !py-2" onClick={() => rate(c)}><span className="font-semibold">{c}</span><span className="text-[11px] text-slate-500">{LABEL[c]}</span></button>)}</div></div>}
          </div>)}
      </section>
      <aside className="grid content-start gap-3" aria-label="Weak spots">
        <div className="card"><h2 className="font-semibold">Weak-spot radar</h2><p className="mb-2 text-xs text-slate-600">Your confidence rolled up to the job’s requirements — not just to individual cards.</p>
          <ul className="grid gap-2">{p.weak_spots.map((w) => (
            <li key={w.requirement_id} className="text-sm"><div className="flex justify-between gap-2"><span className="truncate" title={w.text}><span className="font-mono text-xs text-slate-500">{w.requirement_id}</span> {w.text}{w.priority === 'must' && <span className="ml-1 text-[10px] font-semibold text-red-600">MUST</span>}</span><span className="text-slate-600">{w.avg_confidence ?? '—'}</span></div>
              <div className="h-1.5 rounded bg-slate-200"><div className={`h-full rounded ${w.avg_confidence === null ? '' : w.avg_confidence < 3 ? 'bg-red-500' : w.avg_confidence < 4 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${((w.avg_confidence ?? 0) / 5) * 100}%` }} /></div>
              <p className="text-[11px] text-slate-500">{w.practised}/{w.cards} cards practised</p></li>))}</ul></div>
      </aside>
    </div>
  );
}