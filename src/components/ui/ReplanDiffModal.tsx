"use client";

import React from "react";
import { X, AlertTriangle, ArrowRight, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { PlanPreview } from "@/domain/types";
import { formatDisplayDateIST } from "@/domain/dates";
import { formatMinutesHM } from "@/domain/workload";

interface ReplanDiffModalProps {
  preview: PlanPreview | null;
  loading?: boolean;
  onCancel: () => void;
  onCommit: () => void;
}

export function ReplanDiffModal({
  preview,
  loading = false,
  onCancel,
  onCommit,
}: ReplanDiffModalProps) {
  if (!preview) return null;

  const diff = preview.diff;
  const deadlineSlips = diff?.deadlineSlips || [];
  const carriedOver = diff?.carriedOver || [];
  const moved = diff?.moved || [];
  const unscheduled = diff?.newlyUnscheduled || [];
  const unchangedCount = diff?.unchangedCount ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/65 backdrop-blur-xs">
      <div className="w-full sm:max-w-2xl bg-background border border-hairline rounded-t-xl sm:rounded-lg shadow-2xl overflow-hidden text-xs max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-hairline bg-surface-light dark:bg-surface-dark shrink-0">
          <div>
            <div className="font-bold text-sm flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-500" />
              <span>Preview Replan Changes (v{preview.planVersion})</span>
            </div>
            <p className="text-[11px] text-muted-light dark:text-muted-dark mt-0.5">
              Nothing changes until you commit. Completed, pinned &amp; SmartSight blocks stay untouched.
            </p>
          </div>
          <button
            onClick={onCancel}
            className="p-1.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Summary Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Status
              </div>
              <div
                className={`font-bold text-sm uppercase mt-0.5 ${
                  preview.feasibility.status === "infeasible"
                    ? "text-rose-500"
                    : preview.feasibility.status === "at_risk"
                    ? "text-amber-500"
                    : "text-emerald-500"
                }`}
              >
                {preview.feasibility.status.replace("_", " ")}
              </div>
            </div>
            <div className="p-2.5 rounded border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Moved / Added
              </div>
              <div className="font-mono font-bold text-sm tabular-nums mt-0.5">
                {moved.length}
              </div>
            </div>
            <div className="p-2.5 rounded border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Deadline Slips
              </div>
              <div
                className={`font-mono font-bold text-sm tabular-nums mt-0.5 ${
                  deadlineSlips.length > 0 ? "text-rose-500" : "text-emerald-500"
                }`}
              >
                {deadlineSlips.length}
              </div>
            </div>
            <div className="p-2.5 rounded border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Unchanged
              </div>
              <div className="font-mono font-bold text-sm tabular-nums mt-0.5">
                {unchangedCount}
              </div>
            </div>
          </div>

          {/* Deadline Slips Alert */}
          {deadlineSlips.length > 0 && (
            <div className="p-3 rounded border border-rose-300 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/25 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{deadlineSlips.length} Deadline(s) Slip With This Plan</span>
              </div>
              <div className="space-y-1.5">
                {deadlineSlips.map((slip) => (
                  <div
                    key={slip.taskId}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] pt-1.5 border-t border-rose-200/60 dark:border-rose-900/50 first:border-t-0 first:pt-0"
                  >
                    <span className="font-medium text-foreground">{slip.title}</span>
                    <span className="font-mono tabular-nums text-rose-700 dark:text-rose-300">
                      Due {slip.deadlineDate} →{" "}
                      {slip.projectedCompletionDate || "Unscheduled"}
                      {slip.slipDays < 999 ? ` (+${slip.slipDays}d)` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Carried Over Partial Lectures */}
          {carriedOver.length > 0 && (
            <div className="p-3 rounded border border-amber-300 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>Partial Lectures Carried Over (Only Remaining Time)</span>
              </div>
              {carriedOver.map((c) => (
                <div
                  key={c.taskId}
                  className="flex items-center justify-between text-[11px] gap-2"
                >
                  <span className="font-medium">{c.title}</span>
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300 shrink-0">
                    {c.remainingVideoMinutes != null
                      ? `${formatMinutesHM(c.remainingVideoMinutes)} video left`
                      : `${formatMinutesHM(c.remainingStudyMinutes)} left`}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Moved / Replanned List */}
          <div className="border border-hairline rounded overflow-hidden">
            <div className="px-3 py-2 bg-surface-light dark:bg-surface-dark border-b border-hairline font-semibold uppercase tracking-wider text-[10px] text-muted-light dark:text-muted-dark flex items-center justify-between">
              <span>What Changes</span>
              <span>{moved.length} item(s)</span>
            </div>
            {moved.length === 0 ? (
              <div className="p-4 text-center text-muted-light dark:text-muted-dark flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>Everything already fits — no tasks moved.</span>
              </div>
            ) : (
              <div className="divide-y divide-hairline max-h-60 overflow-y-auto">
                {moved.slice(0, 25).map((m) => (
                  <div
                    key={m.taskId}
                    className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{m.title}</div>
                      <div className="text-[10px] text-muted-light dark:text-muted-dark">
                        {m.reason}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] shrink-0">
                      <span className="text-muted-light dark:text-muted-dark">
                        {m.fromDate ? formatDisplayDateIST(m.fromDate) : "Backlog"}
                      </span>
                      <ArrowRight className="w-3 h-3 text-muted-light dark:text-muted-dark" />
                      <span className="font-semibold">
                        {m.toDate ? formatDisplayDateIST(m.toDate) : "Unscheduled"}
                      </span>
                      <span className="text-[10px] text-muted-light dark:text-muted-dark">
                        ({formatMinutesHM(m.toMinutes)})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Unscheduled Residual Backlog */}
          {unscheduled.length > 0 && (
            <div className="p-3 rounded border border-hairline bg-surface-light dark:bg-surface-dark space-y-1.5">
              <div className="font-semibold text-muted-light dark:text-muted-dark uppercase text-[10px] tracking-wider">
                Residual Backlog ({unscheduled.length} items could not fit)
              </div>
              {unscheduled.map((u) => (
                <div
                  key={u.taskId}
                  className="flex items-center justify-between text-[11px] gap-2"
                >
                  <span className="truncate">{u.title}</span>
                  <span className="font-mono tabular-nums text-rose-500 shrink-0">
                    {formatMinutesHM(u.remainingMinutes)} unplaced
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 border-t border-hairline bg-surface-light dark:bg-surface-dark flex items-center justify-end gap-2 shrink-0">
          <button
            onClick={onCancel}
            disabled={loading}
            className="px-3.5 py-2 border border-hairline rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium"
          >
            Cancel (keep current week)
          </button>
          <button
            onClick={onCommit}
            disabled={loading}
            className="px-4 py-2 bg-neutral-900 text-white dark:bg-white dark:text-black rounded font-medium hover:opacity-90 disabled:opacity-50"
          >
            {loading ? "Saving..." : `Commit v${preview.planVersion}`}
          </button>
        </div>
      </div>
    </div>
  );
}
