# AI Workflow Builder

Full-stack TypeScript application for designing, executing, and inspecting configurable multi-step AI workflows.

## Product features
- React + TypeScript workflow editor with add/remove/reorder controls and execution timeline
- Node.js/TypeScript execution engine
- Five step types: LLM, retrieval, HTTP/API, condition, and transform
- Step-to-step output chaining with `{{steps.<id>.output}}` references
- Conditional step execution, retries, timeouts, and fail-fast behavior
- Per-step model selection through an OpenAI-compatible model router
- Structured run/step execution traces for debugging
- PostgreSQL schemas and recorder adapter for workflows, versions, runs, and step history
- Redis queue/cache adapter for background jobs and short-lived run state
- S3-compatible artifact storage adapter
- Docker Compose stack for frontend, backend, PostgreSQL, and Redis

## Verification performed locally
Core execution engine was compiled with TypeScript 5.8.3 and tested on Node 22:
- 8/8 automated workflow tests passed
- Tests cover all five step types, output chaining, conditional skipping, model routing, retries, timeouts, validation, and execution recording
- 250/250 deterministic benchmark workflows completed successfully

The local benchmark uses stubbed model/retrieval/HTTP executors, so its latency numbers measure workflow-engine overhead only; they are not production API latency claims.

## Run with dependencies installed
```bash
cd backend
npm install
npm run build
npm test
npm run benchmark

cd ../frontend
npm install
npm run build
```

Or start the container stack with `docker compose up --build`.
