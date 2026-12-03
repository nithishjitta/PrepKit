import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });
dotenv.config({ path: path.resolve(here, '../.env') });

const str = (k, d = '') => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const num = (k, d) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? v : d;
};

/** Lazy getters so callers (e.g. the batch CLI) can adjust process.env before first read. */
export const config = {
  get isProd() { return str('NODE_ENV', 'development') === 'production'; },
  get allowPrivateHosts() {
    const v = process.env.ALLOW_PRIVATE_HOSTS;
    if (v === 'true') return true;
    if (v === 'false') return false;
    return !this.isProd;
  },
  llm: {
    get provider() { return str('LLM_PROVIDER', 'openai-compatible'); },
    get baseUrl() { return str('LLM_BASE_URL', 'https://api.groq.com/openai/v1'); },
    get apiKey() { return str('LLM_API_KEY'); },
    get model() { return str('LLM_MODEL', 'llama-3.3-70b-versatile'); },
    get fastModel() { return str('LLM_MODEL_FAST') || str('LLM_MODEL', 'llama-3.3-70b-versatile'); },
    get tpm() { return num('LLM_TPM', 9000); },
    get rpm() { return num('LLM_RPM', 25); },
    get maxRetries() { return num('LLM_MAX_RETRIES', 6); },
  },
  retrieval: {
    get maxPages() { return num('MAX_PAGES', 6); },
    get timeoutMs() { return num('FETCH_TIMEOUT_MS', 10000); },
    get minDelayMs() { return num('FETCH_MIN_DELAY_MS', 400); },
    get maxBytes() { return num('FETCH_MAX_BYTES', 1_500_000); },
    get discussionEnabled() { return str('DISCUSSION_ENABLED', 'true') !== 'false'; },
  },
  server: {
    get port() { return num('PORT', 4000); },
    get mongoUri() { return str('MONGODB_URI', 'mongodb://127.0.0.1:27017/prepkit'); },
    get jwtSecret() { return str('JWT_SECRET'); },
    get corsOrigin() { return str('CORS_ORIGIN'); },
  },
};
