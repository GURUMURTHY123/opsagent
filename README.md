# OpsAgent

An AI operations assistant for a small field-service business, built to show how a production-style LLM agent is put together: **typed tool calling with Claude**, **human approval for writes**, **RAG over PDFs with pgvector**, and the same tools exposed over **MCP** for Claude Desktop. NestJS + TypeScript backend, Next.js frontend, Postgres + Redis, Docker Compose.

```
Next.js UI ──SSE──▶ NestJS API ──▶ Claude (tool loop) ──▶ tools ──▶ Postgres (+pgvector)
Claude Desktop ──MCP (Streamable HTTP)──▶ same tools            ╲──▶ BullMQ/Redis (embedding worker)
```

**New here? Start with [`GETTING_STARTED.md`](GETTING_STARTED.md)** for setup and a tour. Then [`docs/DESIGN.md`](docs/DESIGN.md) for the architecture and [`docs/API.md`](docs/API.md) for the endpoints.

## What it does

| Ask the assistant… | What happens |
|---|---|
| "Which invoices are overdue?" | Claude calls `list_invoices(overdueOnly=true)` and summarises. |
| "Book a furnace tune-up for Ava next Tuesday 9am" | `find_customers` → `create_job` is **queued for approval**; an Approve/Reject card appears. Nothing is written until you approve. |
| "What's our policy on emergency call-out fees?" | `search_docs` runs a vector search over uploaded PDFs and the answer cites `[Title p.N]`. |
| From Claude Desktop: "How many jobs are in progress?" | Same tools over MCP at `/mcp`. |

## Quick start

Prereqs: Node 22+, Docker Desktop, an Anthropic API key. Voyage AI key optional (without it a deterministic offline embedder is used so the pipeline still runs, just not semantically).

```bash
cp .env.example .env            # add ANTHROPIC_API_KEY (and VOYAGE_API_KEY if you have one)
npm install
docker compose up -d postgres redis
npm run db:migrate              # applies prisma/migrations (creates the pgvector extension)
npm run db:seed                 # demo customers, jobs, invoices
npm run dev:api                 # http://localhost:4000  (GET /health)
npm run dev:web                 # http://localhost:3000
```

Everything in Docker instead: `docker compose up --build` (API on 4000, web on 3000).

## Project layout

```
apps/api/src
  agent/        the Claude tool-calling loop (agent.service.ts) + system prompt
  tools/        ToolRegistry, ToolRunner, tool definitions (business.tools.ts, search-docs.tool.ts)
  approvals/    PendingAction state machine + REST
  rag/          chunker, embedding providers (Voyage / offline hash), BullMQ worker, pgvector search
  chat/         conversations + SSE controller
  mcp/          MCP server exposing the registry over Streamable HTTP
  business/     customers / jobs / invoices data access + dashboard REST
apps/web        Next.js 15 UI: chat with streaming + approval cards, documents, dashboard
docs/           DESIGN.md (architecture), API.md (REST/SSE contract)
```

## Key design decisions

- **One tool definition, two adapters.** `defineTool()` objects are converted to Anthropic `tools[]` and to MCP tools. Adding a tool is one file and one line in `tools.module.ts`.
- **Writes need a human.** `kind: 'write'` tools never execute from the agent loop; `ToolRunner` stores a `PendingAction` and the model is told it's queued. `POST /approvals/:id/approve` re-validates the input and runs the real side effect in a transaction.
- **Hand-written agent loop, streamed.** `client.beta.messages.stream()` + `finalMessage()`; text deltas go to the UI as they arrive; all `tool_use` blocks in a turn run in parallel and return in one `user` message; `max_tokens` with a pending tool call and `refusal` stop the turn instead of executing truncated input. Server-side refusal fallbacks are enabled (`fallbacks: 'default'`); delete two lines in `agent.service.ts` to turn them off.
- **Prompt-cache friendly.** Static system prompt with `cache_control`, alphabetised tool list, per-request data only in user messages.
- **History replay.** Each assistant turn is stored as one row whose `content` is the exact sequence of API messages (tool_use → tool_result → text), so multi-turn context is faithful and the UI still gets one bubble per turn.
- **Offline-first RAG.** `EmbeddingProvider` interface; Voyage when configured, feature-hashing otherwise. pgvector `<=>` cosine distance with an HNSW index.

## Testing

```bash
npm test -w apps/api          # 34 unit tests: chunker, embedder, registry/runner, approvals, agent loop (fake Claude)
npm run typecheck             # both apps
npm run build -w apps/web
```

CI (`.github/workflows/ci.yml`) runs typecheck + tests for the API and typecheck + build for the web app.

## Connecting Claude Desktop (MCP)

Add to `claude_desktop_config.json` (an HTTP MCP server with a bearer token; `MCP_TOKEN` defaults to `dev-mcp-token`):

```json
{ "mcpServers": { "opsagent": { "url": "http://localhost:4000/mcp", "headers": { "Authorization": "Bearer dev-mcp-token" } } } }
```

In production you would replace the static token with OAuth: the API becomes an OAuth resource server (for example Auth0), advertises `/.well-known/oauth-protected-resource`, and the guard validates the JWT audience and scopes per tool.

## Environment

| Var | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | required for chat |
| `CLAUDE_MODEL` | default `claude-opus-5` |
| `VOYAGE_API_KEY` | optional; enables real embeddings (`voyage-3.5-lite`, 1024-dim) |
| `DATABASE_URL`, `REDIS_URL` | Compose defaults on ports 5433 / 6380 |
| `MCP_TOKEN` | bearer token for `/mcp` |
| `UPLOAD_DIR` | where PDFs are stored |

## License

MIT

## Which models does it support?

Any Claude model via `CLAUDE_MODEL` (`claude-opus-5`, `claude-sonnet-5`, `claude-haiku-4-5`). Other providers (OpenAI, Gemini, local models) are not supported out of the box because the agent loop uses the Anthropic SDK's tool-use and streaming formats; adding one means putting a small provider interface in front of `agent/agent.service.ts`, and the full code to do that is in [`docs/ADDING_A_PROVIDER.md`](docs/ADDING_A_PROVIDER.md). Embeddings are provider-pluggable already (`rag/embeddings/`).

### Running it without paying for an API key

The agent loop needs a model that supports **tool calling**. That rules out most of the very small free models, but several providers do offer tool-capable models on a free tier, and one option needs no key at all.

| Option | Key needed | Why it fits, and what it costs you |
|---|---|---|
| **Ollama**, running locally | **None** | Fully offline and free forever. Pull a tool-capable model (for example a recent Llama or Qwen instruct build) and point the provider at `http://localhost:11434/v1`. Needs roughly 5 GB of disk and 8 GB of free memory, and it is slower than a hosted model. The best choice if you only want the project running |
| **Groq** | Free tier | Very fast, generous request limits, tool calling supported. Context is smaller on the free tier, which matters for the retrieval feature |
| **Google AI Studio** (Gemini) | Free tier | Flash models are free with daily request caps and support tool calling. Note that free-tier prompts may be used for product improvement, so do not send anything sensitive |
| **OpenRouter** | Free tier | One key, many models including free ones, and an OpenAI-compatible endpoint, so the OpenAI provider in `ADDING_A_PROVIDER.md` works unchanged. Daily caps are low but fine for development |
| **Cerebras** | Free tier | Fast, with a daily token allowance |
| **Mistral** | Free tier | A large monthly token allowance on the experiment tier, rate limited |

**Free-tier limits and model availability change often**, so check the provider's own pricing page before relying on any of the figures above. None of these are affiliated with this project.

**Two honest caveats.** First, a smaller free model will follow tool schemas less reliably than a frontier model; expect more malformed tool calls, which is exactly why the agent loop validates every tool input before executing it. Second, the embeddings path is separate: `VOYAGE_API_KEY` is optional, and without it the project falls back to a local deterministic embedder, so retrieval still runs end to end without any key.

**The fastest zero-cost setup** is Ollama for chat plus the built-in fallback embedder. That gets the whole project working, including RAG and the approval flow, with no account anywhere.
