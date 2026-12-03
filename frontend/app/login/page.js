'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Banner, Spinner } from '@/components/ui';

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
    <main id="main" className="mx-auto grid min-h-screen max-w-md content-center gap-4 px-4">
      <div><h1 className="text-2xl font-bold">PrepKit</h1><p className="text-slate-600">Interview prep that researches the company first.</p></div>
      {params.get('reason') === 'expired' && <Banner kind="warning">Your session expired. Please sign in again.</Banner>}
      <form onSubmit={submit} className="card grid gap-3" aria-label={mode === 'login' ? 'Sign in' : 'Create account'}>
        <label className="grid gap-1 text-sm font-medium">Email<input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-medium">Password<input className="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} /><span className="text-xs font-normal text-slate-500">At least 8 characters.</span></label>
        {error && <Banner kind="error">{error}</Banner>}
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />}{mode === 'login' ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="text-sm text-brand-700 underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(null); }}>{mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
      </form>
    </main>
  );
}
export default function LoginPage() { return <Suspense><AuthForm /></Suspense>; }
