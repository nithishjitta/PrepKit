import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../models/index.js';
import { AppError } from '../errors.js';
import { requireAuth, signSession, setSessionCookie, clearSessionCookie } from '../middleware/auth.js';
import * as svc from '../services/kitService.js';
import { OpSchema } from '../kit/ops.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const parse = (schema, data) => { const r = schema.safeParse(data); if (!r.success) throw new AppError('VALIDATION_ERROR', r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), { status: 400, details: r.error.issues }); return r.data; };

const Creds = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(8, 'at least 8 characters').max(200) });
const CaseIn = z.object({ jd: z.string().trim().min(1, 'required').max(20000), company_url: z.string().trim().max(500).default(''), days: z.coerce.number().int().min(1).max(90) });

export function buildRouter() {
  const r = express.Router();
  const authLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } } });
  const createLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 40, keyGenerator: (req) => req.userId || req.ip, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Kit creation limit reached; try again later.' } } });

  r.get('/health', (_req, res) => res.json({ ok: true }));

  r.post('/auth/register', authLimiter, wrap(async (req, res) => {
    const { email, password } = parse(Creds, req.body);
    if (await User.exists({ email })) throw new AppError('EMAIL_TAKEN', 'An account with that email already exists.', { status: 409 });
    const user = await User.create({ email, passwordHash: await bcrypt.hash(password, 12) });
    setSessionCookie(res, signSession(user.id)); res.status(201).json({ user: { id: user.id, email } });
  }));
  r.post('/auth/login', authLimiter, wrap(async (req, res) => {
    const { email, password } = parse(Creds, req.body);
    const user = await User.findOne({ email });
    const ok = user && await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new AppError('INVALID_CREDENTIALS', 'Incorrect email or password.', { status: 401 });
    setSessionCookie(res, signSession(user.id)); res.json({ user: { id: user.id, email } });
  }));
  r.post('/auth/logout', (_req, res) => { clearSessionCookie(res); res.json({ ok: true }); });
  r.get('/auth/me', requireAuth, wrap(async (req, res) => {
    const user = await User.findById(req.userId).select('email');
    if (!user) { clearSessionCookie(res); throw new AppError('UNAUTHENTICATED', 'Account no longer exists.', { status: 401 }); }
    res.json({ user: { id: user.id, email: user.email } });
  }));

  r.use(requireAuth); // everything below is private; every query also filters by req.userId
  r.get('/kits', wrap(async (req, res) => res.json({ kits: await svc.listKits(req.userId) })));
  r.post('/kits', createLimiter, wrap(async (req, res) => { const out = await svc.createKit(req.userId, parse(CaseIn, req.body)); res.status(out.duplicate ? 200 : 202).json(out); }));
  r.post('/kits/bulk', createLimiter, wrap(async (req, res) => {
    const { cases } = parse(z.object({ cases: z.array(z.any()).min(1).max(10) }), req.body);
    const results = [];
    for (const [i, c] of cases.entries()) {
      const p = CaseIn.safeParse({ ...c, days: c?.days ?? 5 });
      if (!p.success) { results.push({ index: i, error: { code: 'VALIDATION_ERROR', message: p.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ') } }); continue; }
      results.push({ index: i, ...(await svc.createKit(req.userId, p.data)) });
    }
    res.status(202).json({ results });
  }));
  r.get('/kits/:id', wrap(async (req, res) => res.json(await svc.getKit(req.userId, req.params.id))));
  r.delete('/kits/:id', wrap(async (req, res) => { await svc.deleteKit(req.userId, req.params.id); res.json({ ok: true }); }));
  r.post('/kits/:id/retry', wrap(async (req, res) => { await svc.retryKit(req.userId, req.params.id); res.status(202).json({ ok: true }); }));
  r.post('/kits/:id/ops', wrap(async (req, res) => {
    const { ops } = parse(z.object({ ops: z.array(OpSchema).min(1).max(50) }), req.body);
    res.json(await svc.applyKitOps(req.userId, req.params.id, ops));
  }));
  r.post('/kits/:id/regenerate', wrap(async (req, res) => {
    const body = parse(z.object({ section: z.enum(['brief', 'category', 'schedule']), category: z.enum(['technical', 'behavioural', 'system-design', 'company-fit']).optional(), force: z.boolean().optional() }), req.body);
    res.status(202).json(await svc.startRegeneration(req.userId, req.params.id, body));
  }));
  r.get('/kits/:id/practice', wrap(async (req, res) => res.json(await svc.getPractice(req.userId, req.params.id))));
  r.post('/kits/:id/practice', wrap(async (req, res) => {
    const b = parse(z.object({ card_id: z.string().max(12), confidence: z.number().int().min(1).max(5) }), req.body);
    res.json(await svc.reviewCard(req.userId, req.params.id, b.card_id, b.confidence));
  }));
  return r;
}
