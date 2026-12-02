// Collapsible "Tool: name" chip rendered under an assistant message. Closed it
// shows just the tool name and a status dot; expanded it shows the input the
// model sent and the output the tool returned, as JSON.
"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Wrench } from "lucide-react";
import { JsonBlock, Spinner } from "@/components/ui";

export interface ToolChipProps {
  name: string;
  input: unknown;
  output?: unknown;
  isError?: boolean;
  pending?: boolean; // call seen, result not yet received
}

export function ToolChip({ name, input, output, isError, pending }: ToolChipProps) {
  const [open, setOpen] = useState(false);
  const tone = pending
    ? "border-line bg-canvas"
    : isError
      ? "border-red-200 bg-red-50"
      : "border-line bg-canvas";

  return (
    <div className={`rounded-md border text-xs ${tone}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left font-medium text-ink"
        aria-expanded={open}
      >
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <Wrench size={12} className="text-muted" />
        <span>
          Tool: <span className="font-mono">{name}</span>
        </span>
        <span className="ml-auto flex items-center gap-1 text-muted">
          {pending ? <Spinner className="h-3 w-3" /> : isError ? "error" : "ok"}
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-line/70 p-2">
          <div>
            <div className="mb-1 font-semibold text-muted">Input</div>
            <JsonBlock value={input ?? null} />
          </div>
          <div>
            <div className="mb-1 font-semibold text-muted">Output</div>
            {pending ? (
              <div className="text-muted">Waiting for result…</div>
            ) : (
              <JsonBlock value={output ?? null} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
