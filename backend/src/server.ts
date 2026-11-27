import { createServer } from 'node:http';
import { WorkflowEngine, type Workflow } from './workflow.js';

const engine = new WorkflowEngine();

function json(res: any, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true });

  if (req.method === 'POST' && req.url === '/api/workflows/run') {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    try {
      const workflow = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Workflow;
      const startedAt = Date.now();
      const events = await engine.run(workflow);
      return json(res, 200, {
        workflowId: workflow.id,
        events,
        durationMs: Date.now() - startedAt
      });
    } catch (error) {
      return json(res, 400, { error: String(error) });
    }
  }

  return json(res, 404, { error: 'not found' });
});

if (process.env.NODE_ENV !== 'test') {
  server.listen(Number(process.env.PORT ?? 3001), () => {
    console.log('AI Workflow Builder API listening');
  });
}
