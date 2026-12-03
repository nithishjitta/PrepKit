'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { applyLocal } from './localOps';

/**
 * Owns one kit's client state.
 *  - polls while generating or while any section is regenerating
 *  - edits apply locally at once, then go to the server through a SERIAL queue (order preserved, no clobbering)
 *  - a server response only replaces local state when nothing else is in flight, so typing is never overwritten
 */
export function useKit(id) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(0);
  const [toast, setToast] = useState(null);
  const inflight = useRef(0); const chain = useRef(Promise.resolve());

  const load = useCallback(async () => {
    try { const d = await api(`/kits/${id}`); setData((prev) => (inflight.current > 0 && prev ? { ...d, kit: prev.kit } : d)); setError(null); }
    catch (e) { setError(e); }
  }, [id]);

  useEffect(() => { load(); }, [load]);
  const busy = data && (data.status === 'queued' || data.status === 'running' || Object.values(data.regen || {}).some((r) => r.status === 'running'));
  useEffect(() => { if (!busy) return undefined; const t = setInterval(load, 1500); return () => clearInterval(t); }, [busy, load]);

  const send = useCallback((ops, { optimistic = true } = {}) => {
    const list = Array.isArray(ops) ? ops : [ops];
    if (optimistic) setData((d) => (d?.kit ? { ...d, kit: list.reduce(applyLocal, d.kit) } : d));
    inflight.current++; setSaving((n) => n + 1);
    const run = async () => {
      try {
        const r = await api(`/kits/${id}/ops`, { method: 'POST', body: { ops: list } });
        if (inflight.current === 1) setData((d) => (d ? { ...d, kit: r.kit, rev: r.rev } : d));
        return r.kit;
      } catch (e) { setToast({ kind: 'error', text: `Change not saved: ${e.message}` }); await load(); throw e; }
      finally { inflight.current--; setSaving((n) => n - 1); }
    };
    const p = chain.current.then(run, run); chain.current = p.catch(() => {}); return p;
  }, [id, load]);

  const regenerate = useCallback(async (section, category, force = false) => {
    try { await api(`/kits/${id}/regenerate`, { method: 'POST', body: { section, category, force } }); await load(); }
    catch (e) { if (e.code === 'WOULD_OVERWRITE_EDITS' && window.confirm(`${e.message}\n\nReplace your edits?`)) return regenerate(section, category, true); setToast({ kind: 'error', text: e.message }); }
  }, [id, load]);

  const retry = useCallback(async () => { try { await api(`/kits/${id}/retry`, { method: 'POST' }); await load(); } catch (e) { setToast({ kind: 'error', text: e.message }); } }, [id, load]);
  return { data, error, saving, toast, setToast, send, regenerate, retry, reload: load };
}
