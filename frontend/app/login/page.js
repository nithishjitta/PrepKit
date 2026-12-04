'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Banner, Spinner } from '@/components/ui';

const STEPS = [['Read', 'Pulls out only what the posting really asks for — must-haves vs. nice-to-haves.'], ['Research', 'Crawls the company site, hunts for the hiring page, checks public chatter.'], ['Draft', 'Writes questions per category, shaped by how they actually interview.'], ['Verify', 'Code checks every requirement has a question. Gaps go back for a second pass.'], ['Schedule', 'Spreads it across exactly the days you have. Hard stuff first.']];

function AuthForm() {
  const router = useRouter(); const params = useSearchParams();
  const [mode, setMode] = useState('login'); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [error, setError] = useState(null); const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError(null);
    try { await api(`/auth/${mode}`, { method: 'POST', body: { email, password }, redirectOn401: false }); router.replace('/dashboard'); }
    catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden flex-col justify-between bg-ink p-12 text-paper lg:flex">
        <div><p className="eyebrow !text-brand-500">Case file № 001</p><h1 className="mt-3 max-w-md font-display text-5xl leading-[1.05]">Interview prep that does its homework.</h1>
          <p className="mt-4 max-w-md text-stone-300">Most prep tools hand you generic questions. PrepKit investigates the company first, then builds the kit around what it finds.</p></div>
        <ol className="grid gap-4">{STEPS.map(([t, d], i) => (<li key={t} className="flex gap-4"><span className="font-mono text-sm text-brand-500">0{i + 1}</span><div><p className="font-semibold">{t}</p><p className="text-sm text-stone-400">{d}</p></div></li>))}</ol>
      </aside>
      <main id="main" className="grid content-center gap-4 px-6 py-10 sm:px-14">
        <div className="lg:hidden"><p className="eyebrow">PrepKit</p><h1 className="font-display text-3xl">Interview prep that does its homework.</h1></div>
        <div className="max-w-sm"><h2 className="font-display text-2xl">{mode === 'login' ? 'Welcome back' : 'Open a new file'}</h2><p className="text-sm text-stone-600">{mode === 'login' ? 'Sign in to see your kits.' : 'Create an account to start your first kit.'}</p></div>
        {params.get('reason') === 'expired' && <div className="max-w-sm"><Banner kind="warning">Your session expired. Please sign in again.</Banner></div>}
        <form onSubmit={submit} className="card grid max-w-sm gap-3" aria-label={mode === 'login' ? 'Sign in' : 'Create account'}>
          <label className="grid gap-1 text-sm font-semibold">Email<input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="grid gap-1 text-sm font-semibold">Password<input className="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /><span className="text-xs font-normal text-stone-500">At least 8 characters.</span></label>
          {error && <Banner kind="error">{error}</Banner>}
          <button className="btn-primary" disabled={busy}>{busy && <Spinner />}{mode === 'login' ? 'Sign in' : 'Create account'}</button>
          <button type="button" className="text-sm text-brand-700 underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>{mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
        </form>
      </main>
    </div>
  );
}
export default function LoginPage() { return <Suspense><AuthForm /></Suspense>; }