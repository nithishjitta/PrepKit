import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { buildRouter } from './routes/api.js';
import { toErrorBody } from './errors.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  if (config.server.corsOrigin) app.use(cors({ origin: config.server.corsOrigin.split(','), credentials: true }));
  app.use(express.json({ limit: '300kb' }));
  app.use(cookieParser());
  app.use('/api', buildRouter());
  app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such endpoint.' } }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.parse.failed') return res.status(400).json(toErrorBody({ code: 'BAD_JSON', message: 'Request body is not valid JSON.' }));
    if (err?.name === 'ZodError') return res.status(400).json(toErrorBody({ code: 'VALIDATION_ERROR', message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') }));
    const status = err.status && err.status < 600 ? err.status : 500;
    if (status >= 500) console.error(err);
    res.status(status).json(toErrorBody(status >= 500 && !err.code ? { code: 'INTERNAL', message: 'Something went wrong on our side.' } : err));
  });
  return app;
}
