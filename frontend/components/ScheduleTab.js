'use client';
import { EditableText, Banner } from '@/components/ui';
import SectionHeader from '@/components/SectionHeader';

export default function ScheduleTab({ kit, regen, send, regenerate }) {
  const s = kit.schedule; const q = new Map(kit.questions.map((x) => [x.id, x])); const total = s.days.reduce((a, d) => a + d.minutes, 0);
  return (
    <div className="grid gap-4">
      <SectionHeader title={`${s.days_available}-day schedule`} sub={`${total} minutes in total. Hardest and highest-priority material first; the last day is review only.`} regen={regen.schedule} onRegenerate={() => regenerate('schedule')} label="Rebuild schedule" />
      {s.stale && <Banner kind="warning">You edited the schedule by hand, so some questions are not scheduled. Use “Rebuild schedule” to re-plan.</Banner>}
      <ol className="grid gap-3">
        {s.days.map((d) => (
          <li key={d.day} className="card grid gap-2">
            <div className="flex items-baseline justify-between gap-2"><h3 className="font-semibold">Day {d.day}</h3><span className="text-sm text-slate-600">{d.minutes} min</span></div>
            <EditableText label={`focus for day ${d.day}`} value={d.focus} onCommit={(v) => send({ op: 'updateDay', day: d.day, patch: { focus: v } })} />
            {d.question_ids.length === 0 ? <p className="text-sm text-slate-500">Nothing scheduled.</p> : <ul className="grid gap-1 text-sm">{d.question_ids.map((id) => <li key={id} className="flex gap-2"><span className="chip h-fit bg-slate-100 font-mono">{id}</span><span>{q.get(id)?.prompt}</span></li>)}</ul>}
          </li>))}
      </ol>
    </div>
  );
}
