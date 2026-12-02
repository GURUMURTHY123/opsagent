// Inline card for a PendingAction (a write tool the agent wants to run, e.g.
// create_job). Shows the tool name + proposed input and, while PENDING, Approve
// and Reject buttons. After the API responds the card re-renders with the new
// status (EXECUTED / FAILED / REJECTED) and the result or error payload.
"use client";

import { useState } from "react";
import { Check, ShieldAlert, X } from "lucide-react";
import { approvals, errorMessage, type PendingAction } from "@/lib/api";
import { Badge, Button, JsonBlock, Spinner } from "@/components/ui";

interface Props {
  action: PendingAction;
  /** Parent stores the updated action so state survives refetches. */
  onUpdated: (action: PendingAction) => void;
}

export function ApprovalCard({ action, onUpdated }: Props) {
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function decide(kind: "approve" | "reject") {
    setBusy(kind);
    setErr(null);
    try {
      const updated = await (kind === "approve"
        ? approvals.approve(action.id)
        : approvals.reject(action.id));
      onUpdated(updated);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const pending = action.status === "PENDING";
  const border =
    action.status === "EXECUTED"
      ? "border-emerald-300"
      : action.status === "FAILED"
        ? "border-red-300"
        : action.status === "REJECTED"
          ? "border-line"
          : "border-amber-300";

  return (
    <div className={`rounded-lg border-2 bg-surface p-3 text-sm ${border}`}>
      <div className="mb-2 flex items-center gap-2">
        <ShieldAlert size={16} className="text-amber-600" />
        <span className="font-semibold">
          Approval required: <span className="font-mono">{action.toolName}</span>
        </span>
        <span className="ml-auto">
          <Badge status={action.status} />
        </span>
      </div>

      <div className="mb-1 text-xs font-semibold text-muted">Proposed input</div>
      <JsonBlock value={action.input} />

      {action.status === "EXECUTED" && action.result !== undefined && (
        <div className="mt-2">
          <div className="mb-1 text-xs font-semibold text-emerald-700">Result</div>
          <JsonBlock value={action.result} />
        </div>
      )}
      {action.status === "FAILED" && (
        <div className="mt-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          {action.error ?? "Execution failed"}
        </div>
      )}
      {action.status === "REJECTED" && (
        <div className="mt-2 text-xs text-muted">
          Rejected{action.decidedAt ? ` at ${new Date(action.decidedAt).toLocaleString()}` : ""}.
        </div>
      )}
      {err && <div className="mt-2 text-xs text-red-700">{err}</div>}

      {pending && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => decide("approve")} disabled={busy !== null}>
            {busy === "approve" ? <Spinner className="h-3 w-3" /> : <Check size={14} />}
            Approve
          </Button>
          <Button size="sm" variant="secondary" onClick={() => decide("reject")} disabled={busy !== null}>
            {busy === "reject" ? <Spinner className="h-3 w-3" /> : <X size={14} />}
            Reject
          </Button>
        </div>
      )}
    </div>
  );
}
