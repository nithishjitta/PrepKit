#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { AppError } from '../errors.js';

// The batch CLI is an operator tool run against trusted input (possibly localhost company sites).
process.env.ALLOW_PRIVATE_HOSTS ??= 'true';

const { runKitPipeline } = await import('../services/runCase.js');
const { config } = await import('../config.js');

const { values } = parseArgs({ options: { input: { type: 'string' }, output: { type: 'string' }, concurrency: { type: 'string' }, 'case-timeout': { type: 'string' } } });
if (!values.input || !values.output) {
  console.error('Usage: npm run evaluate -- --input <cases.json> --output <kits.json> [--concurrency 2]');
  process.exit(2);
}

let cases;
try { cases = JSON.parse(await fs.readFile(values.input, 'utf8')); if (!Array.isArray(cases)) throw new Error('input must be a JSON array'); }
catch (e) { console.error(`Cannot read input: ${e.message}`); process.exit(2); }

if (config.llm.provider !== 'mock' && !config.llm.apiKey) {
  console.error('LLM_API_KEY is not set. Copy .env.example to .env and fill it in (see README).');
  process.exit(2);
}

const concurrency = Math.max(1, Number(values.concurrency) || Number(process.env.EVAL_CONCURRENCY) || 2);
const caseTimeoutMs = (Number(values['case-timeout']) || 240) * 1000;
const results = new Array(cases.length);
const started = Date.now();

const errorCode = (e) => (e instanceof AppError || e?.code ? e.code : 'INTERNAL_ERROR');
async function writeOut() {
  const body = { version: '1.0', generated_at: new Date().toISOString(), kits: results.filter(Boolean) };
  await fs.mkdir(path.dirname(path.resolve(values.output)), { recursive: true });
  await fs.writeFile(values.output, JSON.stringify(body, null, 2)); // rewritten after every case: a crash still leaves valid partial output
}

async function runOne(c, i) {
  const id = String(c?.id ?? `case-${i + 1}`); const t0 = Date.now();
  const log = (m) => console.error(`[${id}] +${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`);
  try {
    const days = Number(c.days);
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new AppError('CASE_TIMEOUT', `Case exceeded ${caseTimeoutMs / 1000}s.`)), caseTimeoutMs).unref());
    const { kit } = await Promise.race([
      runKitPipeline({ jd: c.jd, companyUrl: c.company_url, days, onProgress: (e) => e.status !== 'running' && log(`${e.step}: ${e.status} — ${e.detail}`) }),
      timeout,
    ]);
    results[i] = { id, status: 'ok', kit, error: null };
    log(`ok (${kit.questions.length} questions, ${kit.coverage.passes} coverage pass(es), uncovered: ${kit.coverage.uncovered_requirement_ids.length})`);
  } catch (e) {
    results[i] = { id, status: 'failed', kit: null, error: { code: errorCode(e), message: e.message } };
    log(`FAILED ${errorCode(e)}: ${e.message}`);
  }
  await writeOut();
}

let next = 0;
await Promise.all(Array.from({ length: Math.min(concurrency, cases.length) }, async () => {
  while (next < cases.length) { const i = next++; await runOne(cases[i], i); }
}));
await writeOut();
const ok = results.filter((r) => r?.status === 'ok').length;
console.error(`Done: ${ok}/${cases.length} ok in ${((Date.now() - started) / 1000).toFixed(1)}s → ${values.output}`);
process.exitCode = 0;
