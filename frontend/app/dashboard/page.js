'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import NewKitForm from '@/components/NewKitForm';
import { Banner, Empty, Spinner } from '@/components/ui';

const STATUS = { queued: ['Queued', 'bg-stone-200 text-stone-700'], running: ['Generating…', 'bg-brand-100 text-brand-700'], ready: ['Ready', 'bg-emerald-100 text-emerald-800'], failed: ['Failed', 'bg-red-100 text-red-800'] };

export default function Dashboard() {
  const router = useRouter();
  const [kits, setKits] = useState(null); const [error, setError] = useState(null); const [user, setUser] = useState(null);
  const load = useCallback(() => api('/kits').then((r) => { setKits(r.kits); setError(null); }).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); api('/auth/me').then((r) => setUser(r.user)).catch(() => {}); }, [load]);
  useEffect(() => { if (!kits?.some((k) => k.status === 'queued' || k.status === 'running')) return undefined; const t = setInterval(load, 2500); return () => clearInterval(t); }, [kits, load]);

  async function remove(id) { if (!window.confirm('Delete this kit permanently?')) return; await api(`/kits/${id}`, { method: 'DELETE' }).catch((e) => setError(e.message)); load(); }
  async function logout() { await api('/auth/logout', { method: 'POST', redirectOn401: false }); router.replace('/login'); }

  return (
    <>
      <header className="border-b border-stone-300/80 bg-paper/90 backdrop-blur"><div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3"><span className="font-display text-xl font-bold">Prep<span className="text-brand-600">Kit</span></span><div className="flex items-center gap-3 text-sm text-slate-600">{user?.email}<button className="btn-ghost" onClick={logout}>Sign out</button></div></div></header>
      <main id="main" className="mx-auto grid max-w-5xl gap-6 px-4 py-6">
        <div><p className="eyebrow">Your desk</p><h1 className="font-display text-4xl leading-tight">What are we preparing for?</h1></div>
        <NewKitForm onCreated={(id) => (id ? router.push(`/kits/${id}`) : load())} />
        <section aria-labelledby="mine"><h2 id="mine" className="mb-3 text-2xl">Open files</h2>
          {error && <Banner kind="error">{error}</Banner>}
          {!kits && !error && <div className="flex items-center gap-2 text-slate-500"><Spinner /> Loading…</div>}
          {kits?.length === 0 && <Empty title="No kits yet">Paste a job description above to create your first one.</Empty>}
          <ul className="grid gap-3 sm:grid-cols-2">
            {kits?.map((k) => { const [label, cls] = STATUS[k.status]; return (
              <li key={k.id} className="card flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2"><Link href={`/kits/${k.id}`} className="font-display text-lg font-semibold leading-snug hover:underline">{k.title}</Link><span className={`chip ${cls}`}>{label}</span></div>
                <p className="text-sm text-slate-600">{k.company || '—'} · {k.days} day{k.days === 1 ? '' : 's'}{k.counts ? ` · ${k.counts.questions} questions · ${k.counts.flashcards} cards` : ''}</p>
                {k.status === 'failed' && <p className="text-sm text-red-700">{k.error?.message}</p>}
                <div className="mt-auto flex gap-2"><Link className="btn-ghost" href={`/kits/${k.id}`}>Open</Link><button className="btn-danger" onClick={() => remove(k.id)} aria-label={`Delete ${k.title}`}>Delete</button></div>
              </li>); })}
          </ul>
        </section>
      </main>
    </>
  );
}