// The chat screen. Owns all chat state: the conversation list, the selected
// conversation's messages, a map of pending actions (approvals) by id, and the
// in-flight streaming turn (via useTurnStream). Children are presentational.
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  chat,
  errorMessage,
  type Conversation,
  type ConversationDetail,
  type PendingAction,
} from "@/lib/api";
import { useTurnStream } from "@/lib/useTurnStream";
import { Alert } from "@/components/ui";
import { ConversationList } from "./ConversationList";
import { MessageThread } from "./MessageThread";
import { Composer } from "./Composer";

export function ChatPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  // Approvals keyed by id. Merged from GET detail, SSE approval_required events,
  // and approve/reject responses, so a decided card keeps its final status even
  // if the API's pendingActions list only returns PENDING ones.
  const [actionsById, setActionsById] = useState<Record<string, PendingAction>>({});
  const [error, setError] = useState<string | null>(null);

  const upsertAction = useCallback((a: PendingAction) => {
    setActionsById((prev) => ({ ...prev, [a.id]: a }));
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const list = await chat.listConversations();
      setConversations(list);
      setError(null);
      return list;
    } catch (e) {
      setError(`Could not load conversations: ${errorMessage(e)}`);
      return [];
    } finally {
      setListLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const d = await chat.getConversation(id);
      setDetail(d);
      setActionsById((prev) => {
        const next = { ...prev };
        for (const a of d.pendingActions ?? []) next[a.id] = a;
        return next;
      });
      setError(null);
    } catch (e) {
      setError(`Could not load conversation: ${errorMessage(e)}`);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const { turn, send, abort, clear, isStreaming } = useTurnStream({
    onApproval: upsertAction,
    onFinished: async (state) => {
      // The turn is persisted server-side; refetch to replace the live bubble
      // with the canonical message + toolTrace, then drop the live state.
      await loadDetail(state.conversationId);
      clear();
      void loadConversations(); // titles / updatedAt may have changed
    },
  });

  // Initial load: fetch the list and select the first (newest) conversation,
  // or the one named in ?c=<id> so a URL can be shared/refreshed.
  useEffect(() => {
    void (async () => {
      const list = await loadConversations();
      const fromUrl = new URLSearchParams(window.location.search).get("c");
      const initial = fromUrl && list.some((c) => c.id === fromUrl) ? fromUrl : list[0]?.id ?? null;
      setSelectedId(initial);
    })();
  }, [loadConversations]);

  // Whenever the selection changes, load its messages and reflect it in the URL.
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
    const url = new URL(window.location.href);
    url.searchParams.set("c", selectedId);
    window.history.replaceState(null, "", url);
  }, [selectedId, loadDetail]);

  async function handleCreate() {
    setCreating(true);
    try {
      const c = await chat.createConversation();
      setConversations((prev) => [c, ...prev]);
      clear();
      setSelectedId(c.id);
    } catch (e) {
      setError(`Could not create conversation: ${errorMessage(e)}`);
    } finally {
      setCreating(false);
    }
  }

  function handleSelect(id: string) {
    if (id === selectedId) return;
    if (isStreaming) abort();
    clear();
    setSelectedId(id);
  }

  function handleSend(text: string) {
    if (!selectedId) return;
    void send(selectedId, text);
  }

  return (
    <div className="flex min-h-0 flex-1">
      <ConversationList
        conversations={conversations}
        selectedId={selectedId}
        loading={listLoading}
        creating={creating}
        onSelect={handleSelect}
        onCreate={handleCreate}
      />
      <section className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-11 shrink-0 items-center border-b border-line bg-surface px-4 text-sm font-medium">
          {detail?.conversation.title ?? (selectedId ? "…" : "No conversation selected")}
        </div>
        {error && (
          <div className="p-3">
            <Alert>{error}</Alert>
          </div>
        )}
        <MessageThread
          messages={detail?.messages ?? []}
          actionsById={actionsById}
          turn={turn && turn.conversationId === selectedId ? turn : null}
          loading={detailLoading && !detail}
          onActionUpdated={upsertAction}
        />
        <Composer
          disabled={!selectedId}
          streaming={isStreaming}
          onSend={handleSend}
          onStop={abort}
        />
      </section>
    </div>
  );
}
