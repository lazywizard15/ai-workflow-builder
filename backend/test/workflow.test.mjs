import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkflowEngine } from '../dist/workflow.js';

class MemoryRecorder {
  started = [];
  events = [];
  finished = [];
  async startRun(runId) { this.started.push(runId); }
  async recordStep(event) { this.events.push(event); }
  async finishRun(runId, status) { this.finished.push([runId, status]); }
}

const baseWorkflow = () => ({
  id: '11111111-1111-1111-1111-111111111111',
  name: 'demo',
  steps: [
    { id: 'classify', name: 'classify', kind: 'llm', input: 'billing request', config: { model: 'fast' } },
    { id: 'retrieve', name: 'retrieve', kind: 'retrieval', input: '{{steps.classify.output}}', config: { topK: 2 } },
    { id: 'format', name: 'format', kind: 'transform', input: '{{steps.retrieve.output}}', config: { operation: 'uppercase' } },
    { id: 'gate', name: 'gate', kind: 'condition', input: 'true' },
    { id: 'notify', name: 'notify', kind: 'http', input: '{{steps.format.output}}', config: { url: 'https://example.test/hook', method: 'POST', runIf: { stepId: 'gate', equals: 'continue' } } }
  ]
});

test('executes all five step types with output chaining', async () => {
  const result = await new WorkflowEngine().run(baseWorkflow(), 'run-1');
  assert.equal(result.length, 5);
  assert.deepEqual(result.map(x => x.kind), ['llm', 'retrieval', 'transform', 'condition', 'http']);
  assert.ok(result.every(x => x.status === 'completed'));
  assert.match(result[1].output ?? '', /result-2/);
  assert.match(result[4].output ?? '', /POST https:\/\/example\.test\/hook/);
});

test('supports conditional branch skipping', async () => {
  const workflow = baseWorkflow();
  workflow.steps[3] = { id: 'gate', name: 'gate', kind: 'condition', input: 'false' };
  const result = await new WorkflowEngine().run(workflow, 'run-2');
  assert.equal(result[4].status, 'skipped');
  assert.equal(result[4].attempts, 0);
});

test('routes each LLM step to its configured model', async () => {
  const calls = [];
  const engine = new WorkflowEngine({
    async complete(model, prompt) { calls.push(model); return `${model}:${prompt}`; }
  });
  await engine.run({
    id: '22222222-2222-2222-2222-222222222222', name: 'models', steps: [
      { id: 'a', name: 'a', kind: 'llm', input: 'one', config: { model: 'fast' } },
      { id: 'b', name: 'b', kind: 'llm', input: '{{steps.a.output}}', config: { model: 'quality' } }
    ]
  }, 'run-model');
  assert.deepEqual(calls, ['fast', 'quality']);
});

test('retries failures and records failed execution trace', async () => {
  let calls = 0;
  const engine = new WorkflowEngine({
    async complete() { calls += 1; throw new Error('provider unavailable'); }
  });
  const result = await engine.run({
    id: '33333333-3333-3333-3333-333333333333', name: 'retry demo',
    steps: [{ id: 'llm', name: 'llm', kind: 'llm', input: 'hello', config: { retries: 2 } }]
  }, 'run-3');
  assert.equal(calls, 3);
  assert.equal(result[0].status, 'failed');
  assert.equal(result[0].attempts, 3);
});

test('enforces timeout and stops the run on failure', async () => {
  const engine = new WorkflowEngine({
    async complete() { await new Promise(r => setTimeout(r, 80)); return 'late'; }
  });
  const result = await engine.run({
    id: '44444444-4444-4444-4444-444444444444', name: 'timeout', steps: [
      { id: 'slow', name: 'slow', kind: 'llm', input: 'hello', config: { timeoutMs: 25, retries: 0 } },
      { id: 'never', name: 'never', kind: 'transform', input: 'x' }
    ]
  }, 'run-timeout');
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'failed');
  assert.match(result[0].error ?? '', /timed out/);
});

test('rejects forward references before execution', async () => {
  await assert.rejects(() => new WorkflowEngine().run({
    id: '55555555-5555-5555-5555-555555555555', name: 'invalid', steps: [
      { id: 'first', name: 'first', kind: 'transform', input: '{{steps.second.output}}' },
      { id: 'second', name: 'second', kind: 'transform', input: 'x' }
    ]
  }, 'run-forward'), /non-prior step/);
});

test('rejects duplicate step ids', async () => {
  await assert.rejects(() => new WorkflowEngine().run({
    id: '66666666-6666-6666-6666-666666666666', name: 'invalid', steps: [
      { id: 'same', name: 'a', kind: 'transform', input: 'x' },
      { id: 'same', name: 'b', kind: 'transform', input: 'y' }
    ]
  }, 'run-dup'), /Duplicate step id/);
});

test('persists run lifecycle and step traces through recorder interface', async () => {
  const recorder = new MemoryRecorder();
  const result = await new WorkflowEngine(undefined, undefined, undefined, recorder).run(baseWorkflow(), 'run-8');
  assert.equal(recorder.started[0], 'run-8');
  assert.equal(recorder.events.length, result.length);
  assert.deepEqual(recorder.finished, [['run-8', 'completed']]);
  assert.ok(recorder.events.every(e => e.runId === 'run-8'));
});
