// Renders the message list for the selected conversation: persisted messages
// from GET /chat/conversations/:id plus, when a turn is in flight, the
// optimistic user bubble and the live assistant bubble being streamed. Tool
// traces become ToolChips and pending actions become ApprovalCards.
"use client";

import { useEffect, useRef } from "react";
import { Bot, User } from "lucide-react";
import type { Message, PendingAction } from "@/lib/api";
import type { TurnState } from "@/lib/useTurnStream";
import { Alert, Spinner } from "@/components/ui";
import { Markdown } from "@/components/Markdown";
import { ToolChip } from "./ToolChip";
import { ApprovalCard } from "./ApprovalCard";

interface Props {
  messages: Message[];
  actionsById: Record<string, PendingAction>;
  turn: TurnState | null;
  loading: boolean;
  onActionUpdated: (a: PendingAction) => void;
}

export function MessageThread({ messages, actionsById, turn, loading, onActionUpdated }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);

  // Keep the newest content in view as messages arrive / text streams.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, turn?.text, turn?.tools.length, turn?.approvals.length, turn?.status]);

  if (loading && messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        {messages.length === 0 && !turn && (
          <div className="py-16 text-center text-sm text-muted">
            Start by asking something like <em>“Which invoices are overdue?”</em> or{" "}
            <em>“Schedule a water heater install for Acme next Tuesday.”</em>
          </div>
        )}

        {messages.map((m) => (
          <Bubble key={m.id} role={m.role}>
            {m.role === "assistant" ? (
              <Markdown text={m.text} />
            ) : (
              <p className="whitespace-pre-wrap text-sm">{m.text}</p>
            )}
            {m.toolTrace?.length > 0 && (
              <div className="mt-2 space-y-1.5">
                {m.toolTrace.map((t, i) => {
                  const action = t.pendingActionId ? actionsById[t.pendingActionId] : undefined;
                  return (
                    <div key={i} className="space-y-1.5">
                      <ToolChip name={t.name} input={t.input} output={t.output} isError={t.isError} />
                      {action && <ApprovalCard action={action} onUpdated={onActionUpdated} />}
                    </div>
                  );
                })}
              </div>
            )}
          </Bubble>
        ))}

        {turn && (
          <>
            <Bubble role="user">
              <p className="whitespace-pre-wrap text-sm">{turn.userText}</p>
            </Bubble>
            <Bubble role="assistant" streaming={turn.status === "streaming"}>
              {turn.text ? (
                <Markdown text={turn.text} />
              ) : turn.status === "streaming" && turn.tools.length === 0 ? (
                <span className="text-sm text-muted">Thinking…</span>
              ) : null}
              {(turn.tools.length > 0 || turn.approvals.length > 0) && (
                <div className="mt-2 space-y-1.5">
                  {turn.tools.map((t) => (
                    <ToolChip
                      key={t.id}
                      name={t.name}
                      input={t.input}
                      output={t.output}
                      isError={t.isError}
                      pending={!t.done}
                    />
                  ))}
                  {turn.approvals.map((a) => (
                    <ApprovalCard
                      key={a.id}
                      action={actionsById[a.id] ?? a}
                      onUpdated={onActionUpdated}
                    />
                  ))}
                </div>
              )}
              {turn.errors.map((e, i) => (
                <div key={i} className="mt-2">
                  <Alert>{e}</Alert>
                </div>
              ))}
              {turn.status === "aborted" && (
                <div className="mt-2 text-xs text-muted">Stopped.</div>
              )}
            </Bubble>
          </>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

function Bubble({
  role,
  streaming,
  children,
}: {
  role: "user" | "assistant";
  streaming?: boolean;
  children: React.ReactNode;
}) {
  const isUser = role === "user";
  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div
        className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${
          isUser ? "bg-slate-200 text-slate-700" : "bg-brand text-white"
        }`}
      >
        {isUser ? <User size={14} /> : <Bot size={14} />}
      </div>
      <div
        className={`max-w-[85%] rounded-lg px-3.5 py-2.5 ${
          isUser ? "bg-brand text-white" : "border border-line bg-surface"
        } ${streaming ? "ring-1 ring-brand/30" : ""}`}
      >
        {children}
      </div>
    </div>
  );
}
