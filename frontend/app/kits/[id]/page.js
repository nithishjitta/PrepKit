'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useKit } from '@/lib/useKit';
import { Banner, Spinner, Toast } from '@/components/ui';
import ProgressPanel from '@/components/ProgressPanel';
import CoverageBoard from '@/components/CoverageBoard';
import BriefTab from '@/components/BriefTab';
import RoleTab from '@/components/RoleTab';
import QuestionsTab from '@/components/QuestionsTab';
import FlashcardsTab from '@/components/FlashcardsTab';
import ScheduleTab from '@/components/ScheduleTab';
import PracticeTab from '@/components/PracticeTab';

const TABS = [['brief', 'Company'], ['role', 'Role'], ['questions', 'Questions'], ['cards', 'Flashcards'], ['schedule', 'Schedule'], ['practice', 'Practice']];

export default function KitPage() {
  const { id } = useParams();
  const { data, error, saving, toast, setToast, send, regenerate, retry } = useKit(id);
  const [tab, setTab] = useState('brief');
  const onKey = (e) => { const i = TABS.findIndex(([k]) => k === tab); if (e.key === 'ArrowRight') setTab(TABS[(i + 1) % TABS.length][0]); if (e.key === 'ArrowLeft') setTab(TABS[(i + TABS.length - 1) % TABS.length][0]); };

  if (error && !data) return <main id="main" className="mx-auto max-w-3xl p-6"><Banner kind="error" action={<Link className="btn-ghost" href="/dashboard">Back</Link>}>{error.status === 404 ? 'That kit does not exist or is not yours.' : error.message}</Banner></main>;
  if (!data) return <main id="main" className="grid min-h-screen place-items-center"><Spinner className="h-6 w-6" /></main>;
  const kit = data.kit; const regen = data.regen || {};
  const notes = kit?.notes?.filter((n) => n.level === 'warning') || [];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-stone-300/80 bg-paper/90 backdrop-blur"><div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3"><Link href="/dashboard" className="text-sm text-brand-700 underline">← All kits</Link>
        <div className="min-w-0 truncate text-center"><span className="font-display text-lg font-semibold">{kit?.role?.title || 'Your kit'}</span>{kit?.source?.company && <span className="text-slate-500"> · {kit.source.company}</span>}</div>
        <div className="flex items-center gap-2 text-xs text-slate-500" aria-live="polite">{saving > 0 ? <><Spinner className="h-3 w-3" /> Saving…</> : kit ? 'All changes saved' : ''}{kit && <button className="btn-ghost no-print" onClick={() => window.print()}>Print</button>}</div></div></header>
      <main id="main" className="mx-auto grid max-w-5xl gap-4 px-4 py-5">
        {data.status !== 'ready' && <ProgressPanel data={data} onRetry={retry} />}
        {kit && (<>
          {kit.source.thin_jd && <Banner kind="warning"><strong>Thin job description.</strong> Only {kit.role.requirements.length} requirement(s) could be found, so this kit is deliberately small. Nothing was invented to fill it out.</Banner>}
          {notes.filter((n) => n.code !== 'THIN_JD').map((n, i) => <Banner key={i} kind="warning">{n.message}</Banner>)}
          {kit.coverage.uncovered_requirement_ids.length > 0 && <Banner kind="warning">{kit.coverage.uncovered_requirement_ids.length} requirement(s) currently have no question (you may have deleted them). Regenerate the category to restore coverage.</Banner>}
          <CoverageBoard kit={kit} />
          <div role="tablist" aria-label="Kit sections" className="no-print flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-stone-300 bg-white/70 p-1" onKeyDown={onKey}>
            {TABS.map(([k, label]) => <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)} className={`whitespace-nowrap rounded-xl px-3.5 py-1.5 text-sm font-semibold transition ${tab === k ? 'bg-ink text-paper' : 'text-stone-600 hover:bg-stone-200/70'}`}>{label}</button>)}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'brief' && <BriefTab kit={kit} regen={regen} send={send} regenerate={regenerate} />}
            {tab === 'role' && <RoleTab kit={kit} send={send} />}
            {tab === 'questions' && <QuestionsTab kit={kit} regen={regen} send={send} regenerate={regenerate} />}
            {tab === 'cards' && <FlashcardsTab kit={kit} send={send} />}
            {tab === 'schedule' && <ScheduleTab kit={kit} regen={regen} send={send} regenerate={regenerate} />}
            {tab === 'practice' && <PracticeTab kitId={id} kit={kit} />}
          </div></>)}
      </main>
      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}