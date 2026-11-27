import React, { useMemo, useState } from 'react';

type StepKind = 'llm' | 'transform' | 'condition' | 'http' | 'retrieval';
type StepConfig = {
  model?: string;
  operation?: 'uppercase' | 'lowercase' | 'json';
  expression?: string;
  method?: 'GET' | 'POST';
  url?: string;
  retries?: number;
  timeoutMs?: number;
  topK?: number;
  runIf?: { stepId: string; equals: string };
};
type Step = { id: string; name: string; kind: StepKind; input: string; config?: StepConfig };
type ExecutionEvent = {
  stepId: string;
  stepName: string;
  kind: StepKind;
  status: 'completed' | 'failed' | 'skipped';
  attempts: number;
  durationMs: number;
  output?: string;
  error?: string;
};

const kinds: StepKind[] = ['llm', 'retrieval', 'transform', 'condition', 'http'];

export default function App() {
  const [name, setName] = useState('Customer Support Triage');
  const [steps, setSteps] = useState<Step[]>([
    { id: 'classify', name: 'Classify request', kind: 'llm', input: 'Classify this customer request.', config: { model: 'fast', retries: 1, timeoutMs: 5000 } },
    { id: 'retrieve', name: 'Retrieve policy', kind: 'retrieval', input: '{{steps.classify.output}}', config: { topK: 3 } },
    { id: 'respond', name: 'Draft response', kind: 'llm', input: 'Use this context: {{steps.retrieve.output}}', config: { model: 'quality', retries: 1, timeoutMs: 8000 } }
  ]);
  const [events, setEvents] = useState<ExecutionEvent[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  const payload = useMemo(() => ({
    id: '11111111-1111-1111-1111-111111111111',
    name,
    version: 1,
    steps
  }), [name, steps]);

  const update = (index: number, patch: Partial<Step>) => {
    setSteps(current => current.map((step, i) => i === index ? { ...step, ...patch } : step));
  };

  const updateConfig = (index: number, patch: Partial<StepConfig>) => {
    setSteps(current => current.map((step, i) => i === index
      ? { ...step, config: { ...(step.config ?? {}), ...patch } }
      : step));
  };

  const addStep = () => setSteps(current => [...current, {
    id: `step-${current.length + 1}`,
    name: `Step ${current.length + 1}`,
    kind: 'llm',
    input: '',
    config: { model: 'fast', retries: 1, timeoutMs: 5000 }
  }]);

  const removeStep = (index: number) => setSteps(current => current.filter((_, i) => i !== index));

  const moveStep = (index: number, delta: number) => {
    setSteps(current => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const runWorkflow = async () => {
    setRunning(true);
    setError('');
    setEvents([]);
    try {
      const response = await fetch('/api/workflows/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Workflow execution failed');
      setEvents(body.events ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  return <main style={{ maxWidth: 960, margin: '0 auto', fontFamily: 'system-ui', padding: 24 }}>
    <h1>AI Workflow Builder</h1>
    <p>Design multi-step AI automations, connect outputs between steps, and inspect each execution.</p>

    <label>
      Workflow name
      <input value={name} onChange={e => setName(e.target.value)} style={{ marginLeft: 8 }} />
    </label>

    <div style={{ display: 'grid', gap: 12, marginTop: 20 }}>
      {steps.map((step, i) => <section key={step.id} style={{ border: '1px solid #ddd', borderRadius: 8, padding: 14 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <strong>#{i + 1}</strong>
          <input value={step.name} onChange={e => update(i, { name: e.target.value })} />
          <select value={step.kind} onChange={e => update(i, { kind: e.target.value as StepKind })}>
            {kinds.map(kind => <option key={kind}>{kind}</option>)}
          </select>
          <button onClick={() => moveStep(i, -1)} disabled={i === 0}>↑</button>
          <button onClick={() => moveStep(i, 1)} disabled={i === steps.length - 1}>↓</button>
          <button onClick={() => removeStep(i)}>Remove</button>
        </div>

        <textarea
          rows={3}
          value={step.input}
          placeholder="Input; reference prior output as {{steps.step-id.output}}"
          onChange={e => update(i, { input: e.target.value })}
          style={{ width: '100%', marginTop: 8 }}
        />

        {step.kind === 'llm' && <div>
          <label>Model <select value={step.config?.model ?? 'fast'} onChange={e => updateConfig(i, { model: e.target.value })}>
            <option value="fast">fast</option>
            <option value="quality">quality</option>
          </select></label>
          <label style={{ marginLeft: 12 }}>Retries <input type="number" min="0" max="5" value={step.config?.retries ?? 1} onChange={e => updateConfig(i, { retries: Number(e.target.value) })} /></label>
        </div>}

        {step.kind === 'retrieval' && <label>Top K <input type="number" min="1" max="10" value={step.config?.topK ?? 3} onChange={e => updateConfig(i, { topK: Number(e.target.value) })} /></label>}

        {step.kind === 'transform' && <label>Transform <select value={step.config?.operation ?? 'uppercase'} onChange={e => updateConfig(i, { operation: e.target.value as StepConfig['operation'] })}>
          <option value="uppercase">uppercase</option>
          <option value="lowercase">lowercase</option>
          <option value="json">json</option>
        </select></label>}

        {step.kind === 'http' && <div>
          <select value={step.config?.method ?? 'POST'} onChange={e => updateConfig(i, { method: e.target.value as 'GET' | 'POST' })}>
            <option>POST</option><option>GET</option>
          </select>
          <input placeholder="https://api.example.com/hook" value={step.config?.url ?? ''} onChange={e => updateConfig(i, { url: e.target.value })} style={{ width: 360, marginLeft: 8 }} />
        </div>}
      </section>)}
    </div>

    <div style={{ marginTop: 16, display: 'flex', gap: 8 }}>
      <button onClick={addStep}>Add step</button>
      <button onClick={runWorkflow} disabled={running || steps.length === 0}>{running ? 'Running…' : 'Run workflow'}</button>
    </div>

    {error && <p role="alert" style={{ color: 'crimson' }}>{error}</p>}

    {events.length > 0 && <section style={{ marginTop: 24 }}>
      <h2>Execution timeline</h2>
      {events.map(event => <article key={event.stepId} style={{ borderLeft: '3px solid #888', paddingLeft: 12, marginBottom: 12 }}>
        <strong>{event.stepName}</strong> — {event.status} · {event.durationMs} ms · {event.attempts} attempt(s)
        {event.output && <pre style={{ whiteSpace: 'pre-wrap' }}>{event.output}</pre>}
        {event.error && <pre style={{ whiteSpace: 'pre-wrap', color: 'crimson' }}>{event.error}</pre>}
      </article>)}
    </section>}
  </main>;
}
