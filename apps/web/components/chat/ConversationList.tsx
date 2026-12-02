// Left sidebar: the list of conversations (newest first) and a button that
// creates a new one. Purely presentational; the parent owns the data and the
// selected id.
"use client";

import { Plus } from "lucide-react";
import type { Conversation } from "@/lib/api";
import { Button, Spinner } from "@/components/ui";

interface Props {
  conversations: Conversation[];
  selectedId: string | null;
  loading: boolean;
  creating: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

export function ConversationList({ conversations, selectedId, loading, creating, onSelect, onCreate }: Props) {
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Conversations</span>
        <Button size="sm" variant="secondary" onClick={onCreate} disabled={creating}>
          {creating ? <Spinner className="h-3 w-3" /> : <Plus size={14} />}
          New
        </Button>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-2">
        {loading && conversations.length === 0 && (
          <li className="flex justify-center py-6 text-muted">
            <Spinner />
          </li>
        )}
        {!loading && conversations.length === 0 && (
          <li className="px-2 py-6 text-center text-xs text-muted">
            No conversations yet. Click <strong>New</strong> to start.
          </li>
        )}
        {conversations.map((c) => {
          const active = c.id === selectedId;
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onSelect(c.id)}
                className={`w-full rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                  active ? "bg-brand/10 text-brand" : "hover:bg-canvas"
                }`}
              >
                <div className="truncate font-medium">{c.title || "Untitled"}</div>
                <div className="truncate text-[11px] text-muted">
                  {new Date(c.updatedAt).toLocaleString()}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
