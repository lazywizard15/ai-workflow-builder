import { performance } from 'node:perf_hooks';
import { WorkflowEngine } from './dist/workflow.js';

const engine = new WorkflowEngine();
const workflow = {
  id: '77777777-7777-7777-7777-777777777777',
  name: 'benchmark',
  steps: [
    { id: 'llm', name: 'llm', kind: 'llm', input: 'customer refund request', config: { model: 'fast' } },
    { id: 'retrieve', name: 'retrieve', kind: 'retrieval', input: '{{steps.llm.output}}', config: { topK: 3 } },
    { id: 'transform', name: 'transform', kind: 'transform', input: '{{steps.retrieve.output}}', config: { operation: 'json' } },
    { id: 'gate', name: 'gate', kind: 'condition', input: 'true' },
    { id: 'http', name: 'http', kind: 'http', input: '{{steps.transform.output}}', config: { url: 'https://example.test/hook', runIf: { stepId: 'gate', equals: 'continue' } } }
  ]
};

const durations = [];
let success = 0;
for (let i = 0; i < 250; i++) {
  const t0 = performance.now();
  const events = await engine.run(workflow, `bench-${i}`);
  durations.push(performance.now() - t0);
  if (events.length === 5 && events.every(e => e.status === 'completed')) success += 1;
}
durations.sort((a, b) => a - b);
const percentile = p => durations[Math.min(durations.length - 1, Math.floor(p * durations.length))];
console.log(JSON.stringify({
  runs: durations.length,
  successful_runs: success,
  success_rate: success / durations.length,
  median_local_ms: Number(percentile(0.5).toFixed(3)),
  p95_local_ms: Number(percentile(0.95).toFixed(3))
}, null, 2));
