import { z } from 'zod';
import { normalizeText, tokens, jaccard, wordCount, clip } from '../util.js';

const subset = (a, b) => { const A = new Set(tokens(a)); const B = new Set(tokens(b)); const [s, l] = A.size <= B.size ? [A, B] : [B, A]; return s.size > 0 && [...s].every((t) => l.has(t)); };
import { extractRequirementsPrompt } from '../llm/prompts.js';

const Raw = z.object({
  company: z.string().nullable().optional(),
  role_title: z.string().optional().default(''),
  seniority: z.string().optional().default('unspecified'),
  location: z.string().optional().default(''),
  responsibilities: z.array(z.any()).optional().default([]),
  requirements: z.array(z.any()).optional().default([]),
});

const NICE_CUE = /\b(nice[- ]to[- ]have|bonus( points)?|preferred|a plus|is a plus|are a plus|ideally|desirable|optional|good to have|familiarity|exposure to|extra credit)\b/i;
const MUST_CUE = /\b(required|requirements?|must|minimum|essential|you have|you['’]ll need|you will need|what you['’]ll bring|what we['’]re looking for|qualifications|\d+\+?\s*years?)\b/i;

/** Locate `evidence` in the JD (whitespace/case tolerant). Returns char index or -1. */
function locate(jd, evidence) {
  const direct = jd.toLowerCase().indexOf(String(evidence).toLowerCase().trim());
  if (direct >= 0) return direct;
  const collapsed = jd.replace(/\s+/g, ' '); const idx = collapsed.toLowerCase().indexOf(String(evidence).replace(/\s+/g, ' ').toLowerCase().trim());
  return idx; // index into collapsed text; only used as a grounding check + approximate context
}

/**
 * Deterministic priority from the posting's own wording: the line itself, else the nearest preceding heading.
 * Returns 'must' | 'nice' | null (null = no signal; keep the model's label).
 */
export function inferPriority(jd, evidence) {
  const idx = locate(jd, evidence); if (idx < 0) return null;
  const lines = jd.split('\n'); let offset = 0; let lineNo = 0;
  for (let i = 0; i < lines.length; i++) { if (offset + lines[i].length >= idx) { lineNo = i; break; } offset += lines[i].length + 1; }
  const line = lines[lineNo] || '';
  if (NICE_CUE.test(line)) return 'nice';
  for (let i = lineNo - 1; i >= Math.max(0, lineNo - 25); i--) {
    const l = lines[i].trim(); if (!l) continue;
    const isHeading = /:\s*$/.test(l) || /^#{1,4}\s/.test(l) || (l.length < 60 && !/[.,;]$/.test(l) && !/^[-•*\d]/.test(l));
    if (isHeading) { if (NICE_CUE.test(l)) return 'nice'; if (MUST_CUE.test(l)) return 'must'; break; }
  }
  if (MUST_CUE.test(line)) return 'must';
  return null;
}

/** Evidence must really be in the posting: exact/normalised substring, or ≥85% token overlap. */
export function isGrounded(jd, evidence) {
  const ev = normalizeText(evidence); if (ev.length < 3) return false;
  if (normalizeText(jd).includes(ev)) return true;
  const jdTokens = new Set(tokens(jd)); const evTokens = tokens(evidence);
  return evTokens.length > 0 && evTokens.filter((t) => jdTokens.has(t)).length / evTokens.length >= 0.85;
}

export function normalizeRequirements(jd, raw) {
  const dropped = []; const out = [];
  for (const r of raw.requirements) {
    const text = clip(String(r?.text ?? '').replace(/\s+/g, ' ').trim(), 200);
    const evidence = String(r?.evidence ?? '').trim();
    if (!text) continue;
    if (!isGrounded(jd, evidence || text)) { dropped.push(text); continue; }
    if (out.some((o) => jaccard(o.text, text) >= 0.8 || (o.evidence === clip(evidence, 240) && subset(o.text, text)))) continue; // duplicate
    const kind = ['technical', 'behavioural', 'domain'].includes(r.kind) ? r.kind : 'technical';
    const inferred = inferPriority(jd, evidence || text);
    out.push({ text, kind, priority: inferred ?? (r.priority === 'nice' ? 'nice' : 'must'), evidence: clip(evidence, 240) });
  }
  const capped = out.slice(0, 20).map((r, i) => ({ id: `r${i + 1}`, ...r }));
  return { requirements: capped, dropped };
}

export async function extractRequirements({ jd, llm }) {
  const p = extractRequirementsPrompt(jd);
  const raw = await llm.json({ task: 'extract_requirements', ...p, input: { jd }, schema: Raw, maxTokens: 1800, fast: true, temperature: 0.1 });
  const { requirements, dropped } = normalizeRequirements(jd, raw);
  const resp = (raw.responsibilities || []).map((x) => clip(String(x), 160)).filter((x) => x.length > 3 && isGrounded(jd, x)).slice(0, 8);
  return {
    company: raw.company && isGrounded(jd, raw.company) ? raw.company.trim() : null,
    title: clip(raw.role_title || '', 120), seniority: String(raw.seniority || 'unspecified').toLowerCase(),
    location: clip(raw.location || '', 80), responsibilities: resp, requirements, dropped,
    thin: wordCount(jd) < 60 || requirements.length < 3,
  };
}
