// Typed client for the OpsAgent API (see docs/API.md). Every function here is
// a thin wrapper around fetch that adds the base URL, JSON headers and error
// handling, so components never build URLs or parse responses themselves.
// The TypeScript types mirror the API contract one-to-one.

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000";

// ---------- Types (mirroring docs/API.md) ----------

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export type PendingActionStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "EXECUTED"
  | "FAILED";

export interface PendingAction {
  id: string;
  conversationId: string;
  toolName: string;
  input: unknown;
  status: PendingActionStatus;
  result?: unknown;
  error?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface ToolTrace {
  name: string;
  input: unknown;
  output: unknown;
  isError: boolean;
  pendingActionId?: string;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  toolTrace: ToolTrace[];
  createdAt: string;
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  pendingActions: PendingAction[];
}

export type DocumentStatus = "PENDING" | "PROCESSING" | "READY" | "FAILED";

export interface Document {
  id: string;
  title: string;
  filename: string;
  status: DocumentStatus;
  pages: number;
  chunkCount: number;
  error?: string;
  createdAt: string;
}

export interface SearchResult {
  documentId: string;
  documentTitle: string;
  page: number;
  text: string;
  score: number;
}

export interface BusinessSummary {
  customers: number;
  jobs: { total: number; scheduled: number; inProgress: number; done: number };
  invoices: {
    total: number;
    draft: number;
    sent: number;
    paid: number;
    overdue: number;
    outstandingCents: number;
    paidCents: number;
  };
}

export interface Job {
  id: string;
  title: string;
  status: string;
  scheduledFor: string;
  technician: string;
  customer: { id: string; name: string };
}

export interface Customer {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
}

export interface Invoice {
  id: string;
  amountCents: number;
  status: string;
  dueDate: string;
  customer: { name: string };
  job: { title: string };
}

// SSE event payloads emitted by POST /chat/conversations/:id/turns.
export interface TurnEventMap {
  message_start: { conversationId: string; userMessageId: string };
  text_delta: { text: string };
  tool_call: { id: string; name: string; input: unknown };
  tool_result: { id: string; name: string; output: unknown; isError: boolean };
  approval_required: PendingAction;
  error: { message: string };
  done: { assistantMessageId: string; stopReason: string };
}
export type TurnEventType = keyof TurnEventMap;

// ---------- Low-level helpers ----------

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** fetch + JSON parse + throw on non-2xx. Body may be a plain object (JSON) or FormData. */
async function request<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set("Content-Type", "application/json");

  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body?.message ?? body?.error ?? JSON.stringify(body);
    } catch {
      /* non-JSON error body; keep statusText */
    }
    throw new ApiError(res.status, `${res.status} ${detail}`);
  }
  // 204 or empty body
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// ---------- Chat ----------

export const chat = {
  listConversations: () => request<Conversation[]>("/chat/conversations"),
  createConversation: (title?: string) =>
    request<Conversation>("/chat/conversations", {
      method: "POST",
      json: title ? { title } : {},
    }),
  getConversation: (id: string) =>
    request<ConversationDetail>(`/chat/conversations/${encodeURIComponent(id)}`),
  /**
   * Starts a turn and returns the raw streaming Response. The caller feeds
   * `res.body` to `parseSSE` (lib/sse.ts). We use fetch rather than EventSource
   * because EventSource only supports GET and we need to POST a body.
   */
  startTurn: async (id: string, message: string, signal?: AbortSignal) => {
    const res = await fetch(
      `${API_URL}/chat/conversations/${encodeURIComponent(id)}/turns`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message }),
        signal,
      },
    );
    if (!res.ok || !res.body) {
      throw new ApiError(res.status, `${res.status} ${res.statusText}`);
    }
    return res;
  },
};

// ---------- Approvals ----------

export const approvals = {
  listPending: () => request<PendingAction[]>("/approvals?status=PENDING"),
  approve: (id: string) =>
    request<PendingAction>(`/approvals/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  reject: (id: string) =>
    request<PendingAction>(`/approvals/${encodeURIComponent(id)}/reject`, { method: "POST" }),
};

// ---------- Documents ----------

export const documents = {
  list: () => request<Document[]>("/documents"),
  upload: (file: File, title?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (title) form.append("title", title);
    // No Content-Type header: the browser sets multipart boundary itself.
    return request<Document>("/documents", { method: "POST", body: form });
  },
  remove: (id: string) =>
    request<{ ok: true }>(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  search: (query: string, k?: number) =>
    request<{ results: SearchResult[] }>("/documents/search", {
      method: "POST",
      json: k ? { query, k } : { query },
    }),
};

// ---------- Business ----------

export const business = {
  summary: () => request<BusinessSummary>("/business/summary"),
  jobs: (status?: string) =>
    request<Job[]>(`/business/jobs${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  customers: () => request<Customer[]>("/business/customers"),
  invoices: (status?: string) =>
    request<Invoice[]>(
      `/business/invoices${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
};

// ---------- Formatting helpers shared by pages ----------

export function formatUSD(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
