/** Tiny in-process FIFO with bounded concurrency (free-tier LLM limits make unbounded parallelism counter-productive). */
export function createQueue(concurrency = 2) {
  const pending = []; let active = 0;
  const pump = () => {
    while (active < concurrency && pending.length) {
      const job = pending.shift(); active++;
      Promise.resolve().then(job).catch((e) => console.error('job crashed', e)).finally(() => { active--; pump(); });
    }
  };
  return { push(job) { pending.push(job); pump(); }, get size() { return pending.length + active; } };
}
export const jobQueue = createQueue(Number(process.env.JOB_CONCURRENCY) || 2);
