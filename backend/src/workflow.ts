export type StepKind = 'llm' | 'transform' | 'condition' | 'http' | 'retrieval';

export interface RunIfConfig {
  stepId: string;
  equals: string;
}

export interface StepConfig {
  model?: string;
  operation?: 'uppercase' | 'lowercase' | 'json';
  expression?: string;
  method?: 'GET' | 'POST';
  url?: string;
  retries?: number;
  timeoutMs?: number;
  topK?: number;
  runIf?: RunIfConfig;
}

export interface WorkflowStep {
  id: string;
  name: string;
  kind: StepKind;
  input: string;
  config?: StepConfig;
}

export interface Workflow {
  id: string;
  name: string;
  version?: number;
  steps: WorkflowStep[];
}

export interface ExecutionEvent {
  runId: string;
  stepId: string;
  stepName: string;
  kind: StepKind;
  status: 'completed' | 'failed' | 'skipped';
  input?: string;
  output?: string;
  error?: string;
  attempts: number;
  startedAt: string;
  durationMs: number;
}

export interface ExecutionContext {
  runId: string;
  workflowId: string;
  outputs: Record<string, string>;
}

export interface ModelExecutor {
  complete(model: string, prompt: string): Promise<string>;
}

export interface RetrievalExecutor {
  search(query: string, topK: number): Promise<string[]>;
}

export interface HttpExecutor {
  request(method: 'GET' | 'POST', url: string, body?: string): Promise<string>;
}

export interface ExecutionRecorder {
  startRun(runId: string, workflow: Workflow): Promise<void>;
  recordStep(event: ExecutionEvent): Promise<void>;
  finishRun(runId: string, status: 'completed' | 'failed'): Promise<void>;
}

const noopRecorder: ExecutionRecorder = {
  async startRun() {},
  async recordStep() {},
  async finishRun() {}
};

const defaultModelExecutor: ModelExecutor = {
  async complete(model, prompt) {
    return `[${model}] ${prompt}`;
  }
};

const defaultRetrievalExecutor: RetrievalExecutor = {
  async search(query, topK) {
    return Array.from({ length: Math.max(1, topK) }, (_, i) => `result-${i + 1}:${query}`);
  }
};

const defaultHttpExecutor: HttpExecutor = {
  async request(method, url, body) {
    return `${method} ${url}${body ? ` ${body}` : ''}`;
  }
};

export class WorkflowEngine {
  constructor(
    private readonly models: ModelExecutor = defaultModelExecutor,
    private readonly retrieval: RetrievalExecutor = defaultRetrievalExecutor,
    private readonly http: HttpExecutor = defaultHttpExecutor,
    private readonly recorder: ExecutionRecorder = noopRecorder
  ) {}

  async run(workflow: Workflow, runId = globalThis.crypto.randomUUID()): Promise<ExecutionEvent[]> {
    this.validate(workflow);
    const events: ExecutionEvent[] = [];
    const context: ExecutionContext = { runId, workflowId: workflow.id, outputs: {} };
    await this.recorder.startRun(runId, workflow);

    let runStatus: 'completed' | 'failed' = 'completed';
    for (const step of workflow.steps) {
      const started = Date.now();
      const startedAt = new Date(started).toISOString();

      if (!this.shouldRun(step, context)) {
        const event: ExecutionEvent = {
          runId,
          stepId: step.id,
          stepName: step.name,
          kind: step.kind,
          status: 'skipped',
          attempts: 0,
          startedAt,
          durationMs: Date.now() - started
        };
        events.push(event);
        await this.recorder.recordStep(event);
        continue;
      }

      const retries = Math.max(0, step.config?.retries ?? 1);
      const timeoutMs = Math.max(25, step.config?.timeoutMs ?? 10_000);
      let attempts = 0;
      let lastError: unknown;
      let resolvedInput = '';

      while (attempts <= retries) {
        attempts += 1;
        try {
          resolvedInput = this.resolveTemplate(step.input, context.outputs);
          const output = await this.withTimeout(this.executeStep(step, resolvedInput, context), timeoutMs);
          context.outputs[step.id] = output;
          const event: ExecutionEvent = {
            runId,
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'completed',
            input: resolvedInput,
            output,
            attempts,
            startedAt,
            durationMs: Date.now() - started
          };
          events.push(event);
          await this.recorder.recordStep(event);
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
        }
      }

      if (lastError) {
        runStatus = 'failed';
        const event: ExecutionEvent = {
          runId,
          stepId: step.id,
          stepName: step.name,
          kind: step.kind,
          status: 'failed',
          input: resolvedInput || undefined,
          error: String(lastError),
          attempts,
          startedAt,
          durationMs: Date.now() - started
        };
        events.push(event);
        await this.recorder.recordStep(event);
        break;
      }
    }

    await this.recorder.finishRun(runId, runStatus);
    return events;
  }

  private shouldRun(step: WorkflowStep, context: ExecutionContext): boolean {
    const condition = step.config?.runIf;
    if (!condition) return true;
    const value = context.outputs[condition.stepId];
    if (value === undefined) throw new Error(`Missing condition output for step ${condition.stepId}`);
    return value.trim().toLowerCase() === condition.equals.trim().toLowerCase();
  }

  private validate(workflow: Workflow) {
    if (!workflow.id?.trim()) throw new Error('Workflow id is required');
    if (!workflow.name?.trim()) throw new Error('Workflow name is required');
    if (!workflow.steps?.length) throw new Error('Workflow must contain at least one step');
    const ids = new Set<string>();
    const seen = new Set<string>();
    for (const step of workflow.steps) {
      if (!step.id?.trim()) throw new Error('Every step requires an id');
      if (ids.has(step.id)) throw new Error(`Duplicate step id: ${step.id}`);
      ids.add(step.id);
      if (!step.name?.trim()) throw new Error(`Step ${step.id} requires a name`);
      if (!step.input?.trim()) throw new Error(`Step ${step.id} has empty input`);
      for (const ref of this.templateReferences(step.input)) {
        if (!seen.has(ref)) throw new Error(`Step ${step.id} references non-prior step ${ref}`);
      }
      if (step.config?.runIf && !seen.has(step.config.runIf.stepId)) {
        throw new Error(`Step ${step.id} condition references non-prior step ${step.config.runIf.stepId}`);
      }
      seen.add(step.id);
    }
  }

  private templateReferences(input: string): string[] {
    return [...input.matchAll(/\{\{steps\.([\w-]+)\.output\}\}/g)].map(m => m[1]);
  }

  private async executeStep(step: WorkflowStep, input: string, context: ExecutionContext): Promise<string> {
    switch (step.kind) {
      case 'transform': {
        const operation = step.config?.operation ?? 'uppercase';
        if (operation === 'lowercase') return input.toLowerCase();
        if (operation === 'json') return JSON.stringify({ value: input, workflowId: context.workflowId, runId: context.runId });
        return input.toUpperCase();
      }
      case 'condition': {
        const expression = this.resolveTemplate(step.config?.expression ?? input, context.outputs);
        return /^(true|yes|1|continue)$/i.test(expression.trim()) ? 'continue' : 'stop';
      }
      case 'http': {
        if (!step.config?.url) throw new Error(`HTTP step ${step.id} requires config.url`);
        return this.http.request(step.config.method ?? 'POST', step.config.url, input);
      }
      case 'retrieval': {
        const results = await this.retrieval.search(input, step.config?.topK ?? 3);
        return results.join('\n');
      }
      case 'llm': {
        const model = step.config?.model ?? 'default';
        return this.models.complete(model, input);
      }
    }
  }

  private resolveTemplate(input: string, outputs: Record<string, string>): string {
    return input.replace(/\{\{steps\.([\w-]+)\.output\}\}/g, (_match, stepId: string) => {
      if (!(stepId in outputs)) throw new Error(`Missing output for referenced step ${stepId}`);
      return outputs[stepId];
    });
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let handle: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          handle = setTimeout(() => reject(new Error(`Step timed out after ${timeoutMs}ms`)), timeoutMs);
        })
      ]);
    } finally {
      if (handle) clearTimeout(handle);
    }
  }
}
