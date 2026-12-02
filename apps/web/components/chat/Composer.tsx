// Message composer at the bottom of the chat. Enter sends, Shift+Enter inserts
// a newline. While a turn is streaming the send button becomes a Stop button
// that aborts the fetch.
"use client";

import { useState, type KeyboardEvent } from "react";
import { SendHorizontal, Square } from "lucide-react";
import { Button } from "@/components/ui";

interface Props {
  disabled: boolean; // no conversation selected
  streaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}

export function Composer({ disabled, streaming, onSend, onStop }: Props) {
  const [text, setText] = useState("");

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || streaming || disabled) return;
    onSend(trimmed);
    setText("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="border-t border-line bg-surface p-3">
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          disabled={disabled}
          placeholder={
            disabled
              ? "Select or create a conversation to start"
              : "Ask about jobs, invoices, customers, or your documents… (Enter to send)"
          }
          className="flex-1 resize-none rounded-md border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand disabled:bg-canvas"
        />
        {streaming ? (
          <Button variant="secondary" onClick={onStop} title="Stop generating">
            <Square size={14} /> Stop
          </Button>
        ) : (
          <Button onClick={submit} disabled={disabled || !text.trim()} title="Send">
            <SendHorizontal size={15} /> Send
          </Button>
        )}
      </div>
    </div>
  );
}
