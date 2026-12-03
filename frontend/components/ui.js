'use client';
import { useEffect, useRef, useState } from 'react';

export const Spinner = ({ className = 'h-4 w-4' }) => (<svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" role="status" aria-label="Loading"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>);

export function Empty({ title, children }) {
  return (<div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center"><p className="font-medium text-slate-700">{title}</p>{children && <p className="mt-1 text-sm text-slate-500">{children}</p>}</div>);
}

export function Banner({ kind = 'info', children, action }) {
  const c = { info: 'border-sky-200 bg-sky-50 text-sky-900', warning: 'border-amber-200 bg-amber-50 text-amber-900', error: 'border-red-200 bg-red-50 text-red-900' }[kind];
  return (<div role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${c}`}><div>{children}</div>{action}</div>);
}

export function Toast({ toast, onClose }) {
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(onClose, 6000); return () => clearTimeout(t); }, [toast, onClose]);
  if (!toast) return null;
  return (<div role="alert" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">{toast.text} <button className="ml-3 underline" onClick={onClose}>Dismiss</button></div>);
}

/** Inline editor: edits locally on every keystroke; commits ONE op after the user pauses or blurs. Multiline via textarea. */
export function EditableText({ value, onCommit, label, multiline = false, className = '', placeholder = 'Click to edit' }) {
  const [draft, setDraft] = useState(value ?? ''); const [editing, setEditing] = useState(false);
  const timer = useRef(null); const last = useRef(value ?? '');
  useEffect(() => { if (!editing) { setDraft(value ?? ''); last.current = value ?? ''; } }, [value, editing]);
  const commit = (v) => { clearTimeout(timer.current); if (v !== last.current && v.trim()) { last.current = v; onCommit(v); } };
  const change = (v) => { setDraft(v); clearTimeout(timer.current); timer.current = setTimeout(() => commit(v), 900); };
  if (!editing) {
    return (<button type="button" aria-label={`Edit ${label}`} onClick={() => setEditing(true)} className={`group block w-full cursor-text whitespace-pre-wrap rounded-md px-1.5 py-1 text-left hover:bg-slate-100 ${className}`}>{value || <span className="text-slate-400">{placeholder}</span>}</button>);
  }
  const common = { value: draft, autoFocus: true, 'aria-label': label, className: `input ${className}`, onChange: (e) => change(e.target.value), onBlur: () => { commit(draft); setEditing(false); }, onKeyDown: (e) => { if (e.key === 'Escape') { setDraft(last.current); setEditing(false); } if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); commit(draft); setEditing(false); } } };
  return multiline ? <textarea rows={Math.min(8, Math.max(3, Math.ceil(draft.length / 70)))} {...common} /> : <input {...common} />;
}

export const OriginChip = ({ item }) => {
  if (item.origin === 'user') return <span className="chip bg-emerald-100 text-emerald-800" title="You wrote this. Regeneration never touches it.">yours</span>;
  if (item.origin === 'fallback') return <span className="chip bg-amber-100 text-amber-800" title="Generic template question: the model could not write a specific one.">template</span>;
  if (item.edited) return <span className="chip bg-sky-100 text-sky-800" title="You edited this. Regeneration keeps it.">edited</span>;
  return null;
};
