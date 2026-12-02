# OpsAgent API contract (apps/api, default `http://localhost:4000`)

All JSON unless noted. CORS is open for `http://localhost:3000`. No auth on the REST API in this demo.

## Conversations & chat

- `GET /chat/conversations` → `Conversation[]` — `{ id, title, createdAt, updatedAt }`, newest first.
- `POST /chat/conversations` body `{ title?: string }` → `Conversation`.
- `GET /chat/conversations/:id` → `{ conversation, messages: Message[], pendingActions: PendingAction[] }`
  - `Message` = `{ id, role: "user" | "assistant", text: string, toolTrace: ToolTrace[], createdAt }`
  - `ToolTrace` = `{ name, input, output, isError, pendingActionId? }`
- `POST /chat/conversations/:id/turns` body `{ message: string }` → **SSE stream** (`Content-Type: text/event-stream`).
  Each event is `event: <type>\ndata: <json>\n\n`. Types, in order of appearance:

  | event | data |
  |---|---|
  | `message_start` | `{ conversationId, userMessageId }` |
  | `text_delta` | `{ text }` — append to the assistant bubble |
  | `tool_call` | `{ id, name, input }` |
  | `tool_result` | `{ id, name, output, isError }` |
  | `approval_required` | `PendingAction` — render an approve/reject card |
  | `error` | `{ message }` |
  | `done` | `{ assistantMessageId, stopReason }` |

## Approvals

- `GET /approvals?status=PENDING` → `PendingAction[]`
  - `PendingAction` = `{ id, conversationId, toolName, input, status: "PENDING"|"APPROVED"|"REJECTED"|"EXECUTED"|"FAILED", result?, error?, createdAt, decidedAt? }`
- `POST /approvals/:id/approve` → `PendingAction` (status `EXECUTED` or `FAILED`, with `result`/`error`)
- `POST /approvals/:id/reject` → `PendingAction` (status `REJECTED`)

## Documents (RAG)

- `GET /documents` → `Document[]` — `{ id, title, filename, status: "PENDING"|"PROCESSING"|"READY"|"FAILED", pages, chunkCount, error?, createdAt }`
- `POST /documents` — `multipart/form-data` with field `file` (PDF) and optional `title` → `Document` (status `PENDING`; poll `GET /documents` until `READY`)
- `DELETE /documents/:id` → `{ ok: true }`
- `POST /documents/search` body `{ query, k? }` → `{ results: { documentId, documentTitle, page, text, score }[] }` (debug endpoint used by the Documents page "test search" box)

## Business data (read-only, for dashboard cards)

- `GET /business/summary` → `{ customers, jobs: { total, scheduled, inProgress, done }, invoices: { total, draft, sent, paid, overdue, outstandingCents, paidCents } }`
- `GET /business/jobs?status=` → `Job[]` — `{ id, title, status, scheduledFor, technician, customer: { id, name } }`
- `GET /business/customers` → `Customer[]`
- `GET /business/invoices?status=` → `Invoice[]` — `{ id, amountCents, status, dueDate, customer: { name }, job: { title } }`

## MCP

- `POST /mcp` (Streamable HTTP, `Authorization: Bearer <MCP_TOKEN>`). Not used by the web UI.

## Health

- `GET /health` → `{ ok: true, model, embeddings: "voyage" | "hash" }`
