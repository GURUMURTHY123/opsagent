# Getting started with OpsAgent (plain-English guide)

This guide explains what the project is, how to run it on your laptop, and how to check that everything works. No prior knowledge of the code is needed.

---

## 1. What is this project, in one paragraph?

Imagine a small plumbing company. The office manager usually clicks through screens to find customers, check unpaid invoices, or book a job. OpsAgent lets them do all of that by **typing a normal sentence** into a chat box, for example "Which invoices are overdue?" or "Book a furnace tune-up for Ava next Tuesday". Behind the scenes an AI model (Claude) reads the sentence, decides which of our functions ("tools") to call, calls them, and writes back an answer. Two safety ideas make it realistic:

1. **The AI can read anything, but it cannot change anything on its own.** When it wants to create a job or an invoice, the request is parked in an "approvals" list and a human clicks Approve or Reject.
2. **The AI can answer from company documents.** You upload PDFs (price list, policies). The system cuts them into small pieces, turns each piece into numbers ("embeddings"), and stores them. When you ask a question, it finds the most similar pieces and the AI answers with a page reference like `[Service Policies p.1]`.

The same tools are also exposed through **MCP** (Model Context Protocol), which is a standard way for AI apps like Claude Desktop to call your functions. So Claude Desktop can operate the system too, but it still cannot write without approval.

---

## 2. What is inside the folder?

```
opsagent/
  apps/api/      the backend (NestJS + TypeScript). All the logic lives here.
  apps/web/      the website you click on (Next.js + React).
  docs/          DESIGN.md (how it is built), API.md (list of URLs the backend answers)
  LEARNING.md    a reading order for the code with exercises
  README.md      short technical overview
  docker-compose.yml   starts the database and Redis for you
```

Inside `apps/api/src`, each folder is one idea:

| Folder | In plain words |
|---|---|
| `agent/` | The conversation loop with Claude. Sends your message, receives tool requests, runs them, sends results back, repeats until Claude has an answer. |
| `tools/` | The list of things Claude is allowed to do (find customers, list jobs, search documents, create job, draft invoice). |
| `approvals/` | The "waiting for a human" list for the two write actions. |
| `rag/` | Everything about documents: reading PDFs, cutting them into chunks, embeddings, searching. |
| `chat/` | Saves conversations and streams the answer to the browser word by word. |
| `mcp/` | Lets Claude Desktop (or any MCP client) call the same tools. |
| `business/` | Plain database code for customers, jobs and invoices. |

---

## 3. What you need installed

- **Node.js 22 or newer** (`node -v` to check).
- **Docker Desktop** (for the database and Redis). Open it so the whale icon is running.
- **An Anthropic API key** (starts with `sk-ant-`). Get one at https://platform.claude.com. Without it everything works except the chat itself.
- Optional: a **Voyage AI key** for real document search quality. Without it the project uses a built-in offline stand-in that is deterministic but not "smart".

---

## 4. Start the project (step by step)

Open a terminal and run these commands one at a time from the `opsagent` folder.

```bash
# 1. Go to the project
cd ~/projects/opsagent

# 2. Create your settings file and add your key
cp .env.example .env
#    open .env in any editor and set:  ANTHROPIC_API_KEY=sk-ant-...

# 3. Install libraries (first time only, takes a minute)
npm install

# 4. Start the database (Postgres with the pgvector extension) and Redis
docker compose up -d postgres redis

# 5. Create the tables (first time only)
npm run db:migrate

# 6. Put demo data in (5 customers, 7 jobs, 4 invoices)
npm run db:seed

# 7. Start the backend  ->  http://localhost:4000
npm run dev:api
```

Open a **second terminal** for the website:

```bash
cd ~/projects/opsagent
npm run dev:web        # -> http://localhost:3000
```

If port 3000 is already used by another app on your machine (for example another web app you are developing), run the website on another port instead:

```bash
npx -w apps/web next dev -p 3100     # -> http://localhost:3100
```

---

## 5. Check that it works (5-minute tour)

1. Open http://localhost:4000/health in the browser. You should see `"ok":true` and `"anthropicKeyConfigured":true`.
2. Open the website. Click **Dashboard**. You should see 5 customers, jobs and invoices. This proves the database is connected.
3. Click **Documents**. Upload any PDF that has real text (not a scanned image). Within a few seconds its status turns **READY**. Type a question in "Test search" and press Search. You should see matching passages with page numbers.
4. Click **Chat** → **New**. Ask: *"Which invoices are overdue?"* The answer streams in word by word, and a grey "Tool: list_invoices" chip shows what the AI called.
5. Ask: *"Create a job for Ava Thompson called Furnace tune-up on 2026-10-06 at 9am."* The AI will say it is **awaiting approval** and an Approve / Reject card appears. Click **Approve**. Go to Dashboard: the job is now there. Nothing was created before you clicked.
6. Ask: *"What is our emergency call-out fee?"* (if you uploaded the sample `policy.pdf`). The answer should quote the fee and cite the page.

---

## 6. Which AI models can it use?

**Any Claude model, by changing one line in `.env`:**

```
CLAUDE_MODEL=claude-opus-5        # default, most capable
CLAUDE_MODEL=claude-sonnet-5      # cheaper, still strong
CLAUDE_MODEL=claude-haiku-4-5     # cheapest and fastest
```

Restart the backend after changing it.

**Other companies' models (OpenAI GPT, Google Gemini, Llama, local models) do NOT work out of the box.** The project uses Anthropic's official SDK, and three things are Anthropic-specific: the streaming format, the tool-calling message shapes (`tool_use` / `tool_result` blocks), and the "thinking" setting. If you ever want to support another provider, the change is contained in one file, `apps/api/src/agent/agent.service.ts`: you would put an interface in front of the model call (send messages + tools, receive text and tool calls) and write one implementation per provider. Everything else (tools, approvals, documents, UI) would stay the same. That is a good learning exercise once you are comfortable with the current code. **The complete code for this (interface, Claude and OpenAI implementations, wiring, migration checklist) is in [`docs/ADDING_A_PROVIDER.md`](docs/ADDING_A_PROVIDER.md).**

**Embeddings** (the numbers used for document search) are a separate choice. Claude does not offer an embeddings API, so the project uses Voyage AI when `VOYAGE_API_KEY` is set, and an offline stand-in otherwise. Adding OpenAI embeddings would be a small new class next to `voyage-embedding.provider.ts`.

---

## 7. Everyday commands

| I want to… | Command |
|---|---|
| run the unit tests (29, no network needed) | `npm test` |
| check TypeScript in both apps | `npm run typecheck` |
| reset the demo data | `npm run db:seed` |
| stop the database and Redis | `docker compose down` |
| wipe the database completely | `docker compose down -v` then steps 4–6 again |
| run everything in Docker (no local Node) | `docker compose up --build` |
| see what the backend is doing | watch the terminal running `npm run dev:api` |

---

## 8. Common problems

| Symptom | Cause and fix |
|---|---|
| Chat says "No Anthropic credentials configured" | `.env` has no key, or you did not restart the backend after adding it. |
| `Environment variable not found: DATABASE_URL` or key not detected | The settings file must be named exactly `.env` in the `opsagent` folder. `.env.example` is only a template: run `cp .env.example .env` and edit `.env`, never the example (the example is not git-ignored, so a key in it would be committed). |
| `npm install` fails with `E401` | Your global npm config points at a private company registry. The repo's own `.npmrc` overrides it; make sure you run npm from inside `~/projects/opsagent`. |
| `Cannot connect to the Docker daemon` | Docker Desktop is not running. Open it and wait for the whale icon. |
| Website loads but shows a different app (for example someone else's login page) | Port 3000 belongs to another app. Use `npx -w apps/web next dev -p 3100`. |
| Document shows FAILED with `invalid byte sequence for encoding "UTF8": 0x00` | The PDF's text contained NUL bytes. Fixed in the chunker (control characters are stripped); if you see it, restart the backend, delete the document and upload it again. |
| Search results look like `d i x — D D S Q L` (letters spaced out) | The PDF stored each letter as its own text item. Fixed in the extractor (spacing is now decided by position on the page). Restart the backend, delete the document and upload it again. |
| Document stays PENDING forever | Redis is not running (`docker compose up -d redis`), or the PDF is a scanned image with no text. |
| `Nest can't resolve dependencies` at startup | Start the backend with `npm run dev:api` (uses ts-node). Do not use `tsx`; it drops the metadata NestJS needs. |
| Answers from documents look random | You are on the offline embedder. Add `VOYAGE_API_KEY` to `.env` and re-upload the document. |

---

## 9. Connect Claude Desktop (optional)

Add this to Claude Desktop's config file and restart it. Then ask Claude Desktop "How many jobs are in progress?" and it will call your backend.

```json
{ "mcpServers": { "opsagent": { "url": "http://localhost:4000/mcp", "headers": { "Authorization": "Bearer dev-mcp-token" } } } }
```

---

## 10. Where to go next

Read `docs/DESIGN.md` for the architecture and the reasoning behind each decision. By the end you will be able to explain how every part of this project works.
