import { runPipeline } from '../generation/pipeline.js';
import { createFetcher } from '../retrieval/fetcher.js';
import { createLlm } from '../llm/client.js';
import { createMockLlm } from '../llm/mock.js';
import { config } from '../config.js';

let shared;
/** Shared singletons so rate budgets (TPM/RPM) and per-host throttles are global across concurrent cases. */
export function defaultDeps() {
  if (!shared) shared = { llm: config.llm.provider === 'mock' ? createMockLlm() : createLlm(), fetcher: createFetcher() };
  return shared;
}
export function resetDefaultDeps() { shared = undefined; }

/** The ONE code path used by the web app, the regeneration service and the batch CLI. */
export function runKitPipeline({ jd, companyUrl, days, onProgress, deps = defaultDeps() }) {
  return runPipeline({ jd, companyUrl, days, deps, onProgress });
}
