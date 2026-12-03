import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { AppError } from '../errors.js';

export const COOKIE = 'prepkit_session';
const secret = () => { const s = config.server.jwtSecret; if (!s || s.length < 16) throw new AppError('SERVER_MISCONFIGURED', 'JWT_SECRET must be set (16+ chars).', { status: 500 }); return s; };

export const signSession = (userId) => jwt.sign({ sub: userId }, secret(), { expiresIn: '7d' });
export function setSessionCookie(res, token) {
  const crossSite = !!config.server.corsOrigin;
  res.cookie(COOKIE, token, { httpOnly: true, secure: config.isProd || crossSite, sameSite: crossSite ? 'none' : 'lax', maxAge: 7 * 864e5, path: '/' });
}
export const clearSessionCookie = (res) => res.clearCookie(COOKIE, { path: '/' });

/** Every protected route goes through here. 401 with a distinct code lets the UI tell "expired" from "never signed in". */
export function requireAuth(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next(new AppError('UNAUTHENTICATED', 'Please sign in.', { status: 401 }));
  try { req.userId = jwt.verify(token, secret()).sub; next(); }
  catch (e) { next(e.name === 'TokenExpiredError' ? new AppError('SESSION_EXPIRED', 'Your session expired. Please sign in again.', { status: 401 }) : new AppError('UNAUTHENTICATED', 'Invalid session. Please sign in again.', { status: 401 })); }
}
