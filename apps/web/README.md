# @opsagent/web

The Next.js 15 (App Router) frontend for OpsAgent. It talks to the NestJS API in
`apps/api` (default `http://localhost:4000`, override with `NEXT_PUBLIC_API_URL`).
The backend contract it codes against is `docs/API.md`.

```bash
# from the monorepo root
npm run dev -w apps/web        # http://localhost:3000
npm run typecheck -w apps/web  # tsc --noEmit
npm run build -w apps/web      # next build (standalone output)
```

Dependencies are deliberately minimal: `next`, `react`, `react-dom`,
`tailwindcss` (v4 via `@tailwindcss/postcss`) and `lucide-react` for icons. All
UI primitives are hand-written in `components/ui.tsx`.

## Layout

```
app/
  layout.tsx            root shell (server component): top nav + main area
  globals.css           Tailwind v4 import + design tokens (@theme)
  page.tsx              "/"           -> components/chat/ChatPage
  documents/page.tsx    "/documents"  -> components/DocumentsPage
  dashboard/page.tsx    "/dashboard"  -> components/DashboardPage
components/
  TopNav.tsx            wordmark + links, highlights the active route
  ui.tsx                Button, Card, Badge, Spinner, Alert, JsonBlock
  Markdown.tsx          tiny safe markdown renderer for assistant replies
  chat/
    ChatPage.tsx        owns chat state (list, selected conversation, approvals, live turn)
    ConversationList.tsx  left sidebar + "New" button
    MessageThread.tsx   persisted messages + the live streaming bubble
    ToolChip.tsx        collapsible "Tool: name" with input/output JSON
    ApprovalCard.tsx    Approve / Reject card for a PendingAction
    Composer.tsx        textarea + Send / Stop
  DocumentsPage.tsx     table (polls while processing), upload form, delete, test search
  DashboardPage.tsx     summary cards + jobs / invoices / customers tables
lib/
  api.ts                typed fetch helpers + TS types mirroring docs/API.md
  sse.ts                fetch Response body -> async iterator of {event, data}
  useTurnStream.ts      React hook that runs one chat turn over SSE
```

Route files under `app/` are server components but contain no data fetching;
they only render a client component. Everything that touches the API is a
client component because the API lives on another origin and the chat endpoint
streams.

## Pages

### `/` Chat

- Sidebar lists conversations (`GET /chat/conversations`); **New** calls
  `POST /chat/conversations`. The selected id is mirrored into `?c=<id>` so a
  refresh keeps your place.
- The thread shows `GET /chat/conversations/:id` messages. Assistant text is
  rendered with `components/Markdown.tsx` (paragraphs, headings, bullet and
  numbered lists, fenced code, `**bold**`, `*italic*`, `` `code` ``). It builds
  React elements rather than HTML strings, so model output cannot inject markup.
- Each `toolTrace` entry becomes a collapsible **Tool: name** chip showing the
  input and output as JSON. If a trace has a `pendingActionId`, an
  `ApprovalCard` is rendered under it.
- Sending a message runs a streaming turn (see below). While it streams you see
  your own message immediately, a live assistant bubble, tool chips that flip
  from "waiting" to "ok"/"error" as `tool_result` events arrive, approval cards,
  and any `error` events as red notices. **Stop** aborts the fetch.

### `/documents`

- Table from `GET /documents`. While any row is `PENDING` or `PROCESSING` the
  page re-fetches every 3 seconds; polling stops on its own once everything is
  `READY`/`FAILED`.
- Upload form posts `multipart/form-data` (`file`, optional `title`) to
  `POST /documents`. The returned row is prepended immediately.
- Delete calls `DELETE /documents/:id` after a confirm.
- **Test search** posts `{ query, k: 5 }` to `POST /documents/search` and lists
  each hit with document title, page, score and chunk text; this is the same
  retrieval the agent's `search_docs` tool performs.

### `/dashboard`

- Four stat cards from `GET /business/summary` (customers, jobs by status,
  invoices by status, outstanding vs collected).
- Three tables (first 10 rows each) from `GET /business/jobs`,
  `GET /business/invoices`, `GET /business/customers`. `amountCents` and the
  summary totals are formatted as USD with `Intl.NumberFormat`.

## How SSE parsing works

The chat turn is `POST /chat/conversations/:id/turns`. The browser's built-in
`EventSource` only supports GET, so `lib/api.ts#chat.startTurn` uses `fetch`
and returns the raw `Response`, and `lib/sse.ts#parseSSE` reads
`response.body` (a `ReadableStream<Uint8Array>`) and yields frames:

1. Each chunk is decoded with `TextDecoder(..., { stream: true })` so a
   multi-byte character split across two chunks is reassembled correctly.
2. Bytes are appended to a string buffer; `\r\n` is normalised to `\n`.
3. A frame ends at a blank line (`\n\n`). The parser slices off every complete
   frame in the buffer and keeps the remainder for the next chunk, so a frame
   split across network chunks is handled.
4. Within a frame, each line is split on the first `:` into `field` and
   `value` (with the optional leading space stripped). `event:` sets the type,
   `data:` lines are collected and joined with `\n`, `id:` is kept, comment
   lines (`: ...`) and unknown fields are ignored.
5. When the stream closes, any trailing frame without a final blank line is
   flushed too.

`lib/useTurnStream.ts` consumes those frames and folds them into a `TurnState`:

| event | effect |
|---|---|
| `message_start` | ignored (ids are not needed by the UI) |
| `text_delta` | `text += data.text` |
| `tool_call` | push `{ id, name, input, done: false }` |
| `tool_result` | find the matching call by `id`, attach `output`/`isError`, mark done |
| `approval_required` | push the `PendingAction` and notify the page |
| `error` | append `data.message` to `errors` (rendered as a red notice) |
| `done` | mark the turn finished |

When the turn finishes (or the stream closes), the page refetches the
conversation so the live bubble is replaced by the persisted message with its
canonical `toolTrace`, then clears the live state. Unknown event types are
ignored so the UI keeps working if the API grows new events.

## How approvals work in the UI

Write tools (`create_job`, `draft_invoice`) never execute directly. The agent
queues a `PendingAction` and the stream emits `approval_required` with that
action. The UI renders an `ApprovalCard` showing the tool name, the proposed
input as JSON and **Approve** / **Reject** buttons.

- **Approve** calls `POST /approvals/:id/approve`. The API executes the action
  and returns the action with status `EXECUTED` (with `result`) or `FAILED`
  (with `error`). The card re-renders with a green result block or a red error.
- **Reject** calls `POST /approvals/:id/reject` and the card shows `REJECTED`.

`ChatPage` keeps every action it has seen in an `actionsById` map, merged from
three sources: the `pendingActions` array in `GET /chat/conversations/:id`,
`approval_required` stream events, and approve/reject responses. Cards always
read from that map, so a decision made during a stream survives the refetch
that happens on `done`, and a card for a previously-decided action keeps its
final status even if the API only returns still-pending actions. When a
persisted assistant message has a `toolTrace` entry with a `pendingActionId`,
the card is rendered under that tool chip.

## Docker

```bash
# build from the monorepo root so the workspace lockfile is visible
docker build -f apps/web/Dockerfile -t opsagent-web \
  --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000 .
docker run -p 3000:3000 opsagent-web
```

`next.config.ts` sets `output: "standalone"`, so the runtime stage only copies
`.next/standalone`, `.next/static` and `public`. Because `NEXT_PUBLIC_*`
variables are inlined at build time, the API URL must be passed as a build arg.
