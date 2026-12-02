// React hook that runs one chat turn: POSTs the user's message, reads the SSE
// stream frame by frame (lib/sse.ts) and folds each event into a small state
// object the UI renders as the "in-progress" assistant bubble. When `done`
// arrives the caller is told so it can refetch the persisted conversation.
"use client";

import { useCallback, useRef, useState } from "react";
import { chat, errorMessage, type PendingAction, type TurnEventMap } from "@/lib/api";
import { parseData, parseSSE } from "@/lib/sse";

export interface StreamingTool {
  id: string;
  name: string;
  input: unknown;
  output?: unknown;
  isError?: boolean;
  done: boolean;
}

export interface TurnState {
  conversationId: string;
  userText: string; // echoed immediately so the user sees their own bubble
  text: string; // assistant text accumulated from text_delta events
  tools: StreamingTool[];
  approvals: PendingAction[];
  errors: string[];
  status: "streaming" | "done" | "aborted";
  stopReason?: string;
}

interface Options {
  /** Called after the `done` event (or stream close) so the page can refetch. */
  onFinished?: (state: TurnState) => void;
  /** Called for each approval_required so the page can track the action globally. */
  onApproval?: (action: PendingAction) => void;
}

export function useTurnStream(opts: Options = {}) {
  const [turn, setTurn] = useState<TurnState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Keep the latest callbacks without re-creating `send` on every render.
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const send = useCallback(async (conversationId: string, message: string) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    let state: TurnState = {
      conversationId,
      userText: message,
      text: "",
      tools: [],
      approvals: [],
      errors: [],
      status: "streaming",
    };
    // Every mutation goes through here so React sees a fresh object.
    const update = (patch: (s: TurnState) => TurnState) => {
      state = patch(state);
      setTurn(state);
    };
    update((s) => s);

    try {
      const res = await chat.startTurn(conversationId, message, ac.signal);
      for await (const frame of parseSSE(res.body!)) {
        switch (frame.event as keyof TurnEventMap) {
          case "message_start":
            break;
          case "text_delta": {
            const d = parseData<TurnEventMap["text_delta"]>(frame);
            if (d?.text) update((s) => ({ ...s, text: s.text + d.text }));
            break;
          }
          case "tool_call": {
            const d = parseData<TurnEventMap["tool_call"]>(frame);
            if (d)
              update((s) => ({
                ...s,
                tools: [...s.tools, { id: d.id, name: d.name, input: d.input, done: false }],
              }));
            break;
          }
          case "tool_result": {
            const d = parseData<TurnEventMap["tool_result"]>(frame);
            if (!d) break;
            update((s) => {
              const idx = s.tools.findIndex((t) => t.id === d.id && !t.done);
              const tools = [...s.tools];
              if (idx === -1) {
                // Result without a matching call (shouldn't happen) — still show it.
                tools.push({ id: d.id, name: d.name, input: undefined, output: d.output, isError: d.isError, done: true });
              } else {
                tools[idx] = { ...tools[idx], output: d.output, isError: d.isError, done: true };
              }
              return { ...s, tools };
            });
            break;
          }
          case "approval_required": {
            const d = parseData<PendingAction>(frame);
            if (d) {
              update((s) => ({ ...s, approvals: [...s.approvals, d] }));
              optsRef.current.onApproval?.(d);
            }
            break;
          }
          case "error": {
            const d = parseData<TurnEventMap["error"]>(frame);
            update((s) => ({ ...s, errors: [...s.errors, d?.message ?? "Unknown error"] }));
            break;
          }
          case "done": {
            const d = parseData<TurnEventMap["done"]>(frame);
            update((s) => ({ ...s, status: "done", stopReason: d?.stopReason }));
            break;
          }
          default:
            // Unknown event types are ignored so the UI keeps working if the API adds more.
            break;
        }
      }
      // Stream closed without a `done` event: treat as finished anyway.
      if (state.status === "streaming") update((s) => ({ ...s, status: "done" }));
    } catch (err) {
      if (ac.signal.aborted) {
        update((s) => ({ ...s, status: "aborted" }));
      } else {
        update((s) => ({ ...s, status: "done", errors: [...s.errors, errorMessage(err)] }));
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      optsRef.current.onFinished?.(state);
    }
  }, []);

  const abort = useCallback(() => abortRef.current?.abort(), []);
  const clear = useCallback(() => setTurn(null), []);

  return { turn, send, abort, clear, isStreaming: turn?.status === "streaming" };
}
