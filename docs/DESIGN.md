# OpsAgent — Design

**Status:** approved 21 Sep 2026 · **Author:** Gurumurthy Singamsetty

## 1. What it is

OpsAgent is an AI operations assistant for a small field-service business (plumbers, electricians, HVAC). A dispatcher types plain English and the assistant:

1. **Answers questions** from the business's own data (customers, jobs, invoices) by calling typed tools.
2. **Performs actions** (create a job, draft an invoice) but only after a human approves them.
3. **Answers from documents** (uploaded PDFs like price lists, SOPs, warranty terms) using retrieval-augmented generation (RAG) with citations.
4. Exposes the same tools over the **Model Context Protocol (MCP)** so Claude Desktop or any MCP client can operate the system.

It is deliberately a small, coherent slice of what a production operations system does, built so every module can be read and understood in one sitting.

## 2. Architecture

```
┌──────────────┐  SSE (text/event-stream)  ┌────────────────────────────┐
│  Next.js UI  │ ─────────────────────────▶ │  NestJS API  (apps/api)    │
│  (apps/web)  │ ◀───────── REST ────────── │                            │
└──────────────┘                            │  agent/    Claude tool loop│
                                            │  tools/    ToolRegistry    │
┌──────────────┐   Streamable HTTP /mcp     │  rag/      chunk+embed+ANN │
│ Claude       │ ─────────────────────────▶ │  approvals/ pending writes │
│ Desktop      │                            │  mcp/      MCP server      │
└──────────────┘                            │  jobs/customers/invoices   │
                                            └──────┬──────────┬──────────┘
                                                   │          │ BullMQ
                                          Prisma   │          ▼
                                   ┌───────────────▼───┐  ┌──────────┐
                                   │ Postgres + pgvector│  │  Redis   │
                                   └────────────────────┘  └──────────┘
                                                              │ worker: embed document chunks
```

### Request flow: one chat turn

1. UI `POST /chat/conversations/:id/turns` with `{ message }`. Response is an SSE stream.
2. `AgentService` loads history, builds the Anthropic request: system prompt + tool schemas from `ToolRegistry`.
3. `client.beta.messages.stream(...)` streams text deltas → forwarded as `text_delta` events.
4. On `stop_reason = tool_use`, each `tool_use` block is validated with Zod, executed via the registry, and its result appended as `tool_result`; loop continues. Events `tool_call` and `tool_result` are emitted for the UI.
5. Write tools (`create_job`, `draft_invoice`) do **not** execute. They insert a `PendingAction` row and return `"queued for approval (id …)"`. UI receives an `approval_required` event and renders Approve / Reject.
6. `POST /approvals/:id/approve` executes the action inside a Prisma transaction and records the outcome.
7. Loop ends on `end_turn`; the assistant message and tool trace are persisted; `done` event closes the stream.

### RAG flow

1. `POST /documents` (multipart PDF) stores the file, creates a `Document` row with status `PENDING`, and enqueues an `embed-document` BullMQ job.
2. Worker: extract text per page (`pdf-parse`) → chunk (~800 chars, 150 overlap, page-aware) → embed in batches → insert `DocumentChunk` rows with a `vector(1024)` column → status `READY`.
3. Tool `search_docs(query, k)`: embed the query, `ORDER BY embedding <=> $1 LIMIT k`, return chunks with `{ documentTitle, page, text, score }`. The agent cites `[title p.N]`.

### Embeddings

Claude has no embeddings endpoint. `EmbeddingProvider` interface with two implementations:
- `VoyageEmbeddingProvider` (`voyage-3-lite`, 1024-dim) when `VOYAGE_API_KEY` is set.
- `HashEmbeddingProvider` (deterministic bag-of-words hashing, 1024-dim) for offline dev and tests. Not semantic, but the whole pipeline runs without keys.

### MCP

`@modelcontextprotocol/sdk` `McpServer` mounted at `/mcp` with the Streamable HTTP transport. Every registry tool is registered once; write tools go through the same approval path. Auth: a static bearer token (`MCP_TOKEN`) — enough for a demo, and the README explains how Auth0/OAuth would replace it.

## 3. Data model (Prisma, Postgres)

- `Customer(id, name, email, phone, address)`
- `Job(id, customerId, title, description, status: SCHEDULED|IN_PROGRESS|DONE|CANCELLED, scheduledFor, technician)`
- `Invoice(id, jobId, customerId, amountCents, status: DRAFT|SENT|PAID, dueDate)`
- `Conversation(id, title, createdAt)` · `Message(id, conversationId, role, content JSON, createdAt)`
- `PendingAction(id, conversationId, toolName, input JSON, status: PENDING|APPROVED|REJECTED|EXECUTED|FAILED, resultJson, createdAt, decidedAt)`
- `Document(id, title, filename, status, pages, error)` · `DocumentChunk(id, documentId, page, ordinal, text, embedding vector(1024))`

## 4. Tool surface (single registry, two adapters)

| Tool | Kind | Purpose |
|---|---|---|
| `find_customers(query)` | read | fuzzy search by name/email/phone |
| `list_jobs(status?, customerId?, from?, to?)` | read | filter jobs |
| `get_job(id)` | read | job with customer and invoices |
| `list_invoices(status?, overdueOnly?)` | read | invoices |
| `business_summary()` | read | counts + revenue rollup |
| `search_docs(query, k?)` | read | RAG retrieval with citations |
| `create_job(customerId, title, scheduledFor, …)` | **write** | queued for approval |
| `draft_invoice(jobId, amountCents, dueDate)` | **write** | queued for approval |

Each tool = `{ name, description, kind, inputSchema (Zod), run(input, ctx) }`. `toAnthropicTool()` and `toMcpTool()` adapters convert the same definition.

## 5. Error handling

- Zod validation failure on a tool input → `tool_result` with `is_error: true` so Claude can retry with corrected input.
- Tool runtime error → `is_error: true` with a short message; the exception is logged with the tool name and conversation id.
- `stop_reason = max_tokens` with a pending `tool_use` → abort the turn and tell the user (never execute truncated input).
- `stop_reason = refusal` → surface `stop_details.explanation` to the user.
- Anthropic API errors → typed `Anthropic.APIError` chain; 429/5xx bubble as SSE `error` events.
- Worker failures → BullMQ retries (3, exponential), then `Document.status = FAILED` with the error text.

## 6. Testing

- Unit (Jest): chunker, HashEmbeddingProvider determinism, ToolRegistry adapters, approval state machine, agent loop with a mocked Anthropic stream (text → tool_use → end_turn), search SQL builder.
- Integration (optional, needs Docker): `npm run test:e2e` spins the API against Compose Postgres/Redis and runs one full turn with the hash embedder and a stubbed Claude.
- CI (GitHub Actions): install → typecheck → unit tests.

## 7. Out of scope (YAGNI)

Multi-tenancy, real auth for the UI, billing, file types other than PDF, streaming tool-input deltas to the UI, prompt caching tuning. Each is a natural next exercise and is listed in `LEARNING.md`.
