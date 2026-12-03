import mongoose from 'mongoose';
import { config } from './config.js';
import { createApp } from './app.js';
import { recoverJobs } from './services/kitService.js';

if (!config.server.jwtSecret || config.server.jwtSecret.length < 16) { console.error('JWT_SECRET must be set to a long random string.'); process.exit(1); }
if (config.llm.provider !== 'mock' && !config.llm.apiKey) console.warn('WARNING: LLM_API_KEY is not set; kit generation will fail.');

await mongoose.connect(config.server.mongoUri, { serverSelectionTimeoutMS: 10_000 });
await recoverJobs();
createApp().listen(config.server.port, () => console.log(`API listening on :${config.server.port} (${config.isProd ? 'production' : 'development'})`));
