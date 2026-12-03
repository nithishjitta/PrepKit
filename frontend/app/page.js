'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
export default function Home() {
  const router = useRouter();
  useEffect(() => { api('/auth/me', { redirectOn401: false }).then(() => router.replace('/dashboard')).catch(() => router.replace('/login')); }, [router]);
  return <main id="main" className="grid min-h-screen place-items-center text-slate-500">Loading…</main>;
}
