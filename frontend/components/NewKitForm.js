'use client';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Banner, Spinner } from '@/components/ui';

const TEMPLATE = [{ jd: 'Paste the full job description here…', company_url: 'https://example.com', days: 5 }];

export default function NewKitForm({ onCreated }) {
  const [jd, setJd] = useState(''); const [url, setUrl] = useState(''); const [days, setDays] = useState(5);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(null); const [info, setInfo] = useState(null);
  const file = useRef(null);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError(null); setInfo(null);
    try {
      const r = await api('/kits', { method: 'POST', body: { jd, company_url: url, days: Number(days) } });
      if (r.duplicate) setInfo('You already prepared this exact role and company — opening the existing kit.');
      onCreated(r.id);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function upload(e) {
    const f = e.target.files?.[0]; if (!f) return; setBusy(true); setError(null); setInfo(null);
    try {
      let cases; try { cases = JSON.parse(await f.text()); } catch { throw new Error('That file is not valid JSON.'); }
      if (!Array.isArray(cases) || !cases.length) throw new Error('Expected a JSON array of {jd, company_url, days}.');
      const r = await api('/kits/bulk', { method: 'POST', body: { cases: cases.slice(0, 10).map((c) => ({ jd: c.jd, company_url: c.company_url ?? '', days: c.days ?? 5 })) } });
      const bad = r.results.filter((x) => x.error); const good = r.results.filter((x) => x.id);
      setInfo(`${good.length} kit(s) queued${bad.length ? `, ${bad.length} rejected: ${bad.map((b) => `#${b.index + 1} ${b.error.message}`).join(' | ')}` : ''}.`); onCreated(null);
    } catch (err) { setError(err.message); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  }

  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(TEMPLATE, null, 2)], { type: 'application/json' })); a.download = 'roles-template.json'; a.click(); };

  return (
    <form onSubmit={submit} className="card grid gap-3" aria-label="Create a prep kit">
      <div><p className="eyebrow">New file</p><h2 className="text-2xl">Job description + company</h2></div>
      <label className="grid gap-1 text-sm font-semibold">Job description
        <textarea className="input min-h-40" required maxLength={20000} value={jd} onChange={(e) => setJd(e.target.value)} placeholder="Paste the posting. Short descriptions are fine — the kit will say it is thin rather than invent requirements." />
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <label className="grid gap-1 text-sm font-semibold">Company website<input className="input" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://company.com" /></label>
        <label className="grid gap-1 text-sm font-semibold">Days to prepare<input className="input" type="number" min={1} max={90} required value={days} onChange={(e) => setDays(e.target.value)} /></label>
      </div>
      {error && <Banner kind="error">{error}</Banner>}
      {info && <Banner>{info}</Banner>}
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={busy || !jd.trim()}>{busy && <Spinner />}Generate kit</button>
        <span className="text-sm text-slate-500">or prepare several roles:</span>
        <label className="btn-ghost cursor-pointer">Upload roles (.json)<input ref={file} type="file" accept="application/json,.json" className="sr-only" onChange={upload} /></label>
        <button type="button" className="text-sm text-brand-700 underline" onClick={download}>Template</button>
      </div>
    </form>
  );
}