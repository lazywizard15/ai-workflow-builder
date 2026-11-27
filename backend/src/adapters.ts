import type { ExecutionEvent, ExecutionRecorder, Workflow } from './workflow.js';

export interface SqlClient {
  query<T = unknown>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export class PostgresWorkflowRepository implements ExecutionRecorder {
  constructor(private readonly db: SqlClient) {}

  async createWorkflow(id: string, name: string, version = 1): Promise<void> {
    await this.db.query(
      `INSERT INTO workflows (id, name, version) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, version = EXCLUDED.version, updated_at = now()`,
      [id, name, version]
    );
  }

  async startRun(runId: string, workflow: Workflow): Promise<void> {
    await this.createWorkflow(workflow.id, workflow.name, workflow.version ?? 1);
    await this.db.query(
      `INSERT INTO executions (id, workflow_id, status) VALUES ($1, $2, 'running')`,
      [runId, workflow.id]
    );
  }

  async recordStep(event: ExecutionEvent): Promise<void> {
    await this.db.query(
      `INSERT INTO step_executions
       (id, execution_id, step_id, step_name, kind, status, attempt_count, input, output, error, duration_ms, started_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,now())`,
      [
        `${event.runId}:${event.stepId}`,
        event.runId,
        event.stepId,
        event.stepName,
        event.kind,
        event.status,
        event.attempts,
        JSON.stringify(event.input ?? null),
        JSON.stringify(event.output ?? null),
        event.error ?? null,
        event.durationMs,
        event.startedAt
      ]
    );
  }

  async finishRun(runId: string, status: 'completed' | 'failed'): Promise<void> {
    await this.db.query(
      `UPDATE executions SET status = $2, completed_at = now() WHERE id = $1`,
      [runId, status]
    );
  }
}

export interface RedisLike {
  lPush(key: string, value: string): Promise<number>;
  rPop(key: string): Promise<string | null>;
  setEx(key: string, ttlSeconds: number, value: string): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

export class RedisJobQueue {
  constructor(private readonly redis: RedisLike) {}
  enqueue(job: object) { return this.redis.lPush('workflow:jobs', JSON.stringify(job)); }
  dequeue() { return this.redis.rPop('workflow:jobs'); }
  cacheExecution(id: string, value: object) {
    return this.redis.setEx(`execution:${id}`, 300, JSON.stringify(value));
  }
}

export interface ObjectStore {
  putObject(key: string, body: Uint8Array, contentType: string): Promise<void>;
}

export class S3ArtifactStorage {
  constructor(private readonly store: ObjectStore) {}
  save(key: string, body: Uint8Array, contentType = 'application/octet-stream') {
    return this.store.putObject(key, body, contentType);
  }
}
