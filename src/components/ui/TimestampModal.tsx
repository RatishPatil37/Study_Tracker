"use client";

import React, { useState, useEffect } from "react";
import { X, Clock, CheckCircle2, ArrowRight, AlertCircle } from "lucide-react";
import { formatTimestamp, formatMinutesHM, parseTimestampToSeconds } from "@/domain/workload";
import { StudyTask } from "@/domain/types";

interface TimestampModalProps {
  task: StudyTask | null;
  playbackSpeed?: number;
  suggestedSeconds?: number;
  onClose: () => void;
  onSavePartial: (
    task: StudyTask,
    stoppedAtSeconds: number,
    options?: { newTotalSeconds?: number; openReplan?: boolean }
  ) => Promise<void>;
  onMarkComplete: (task: StudyTask) => Promise<void>;
}

export function TimestampModal({
  task,
  playbackSpeed = 1.5,
  suggestedSeconds,
  onClose,
  onSavePartial,
  onMarkComplete,
}: TimestampModalProps) {
  const [stoppedInput, setStoppedInput] = useState("0:00");
  const [totalInput, setTotalInput] = useState("0:00");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!task) return;
    const totalSec = task.videoTotalSeconds ?? task.estimatedMinutes * 60;
    const initialStopped =
      suggestedSeconds != null
        ? Math.min(totalSec, suggestedSeconds)
        : task.videoStoppedAtSeconds ?? task.completedMinutes * 60;
    setStoppedInput(formatTimestamp(initialStopped));
    setTotalInput(formatTimestamp(totalSec));
    setError(null);
  }, [task, suggestedSeconds]);

  if (!task) return null;

  const parsedStopped = parseTimestampToSeconds(stoppedInput);
  const parsedTotal = parseTimestampToSeconds(totalInput);
  const effectiveTotalSec =
    parsedTotal != null && parsedTotal > 0
      ? parsedTotal
      : task.videoTotalSeconds ?? task.estimatedMinutes * 60;

  const isExceeding = parsedStopped != null && parsedStopped > effectiveTotalSec;
  const remainingSec =
    parsedStopped != null ? Math.max(0, effectiveTotalSec - parsedStopped) : 0;
  const remainingMin = Math.round(remainingSec / 60);
  const watchAtSpeedMin = Math.round(remainingMin / Math.max(1, playbackSpeed));

  const handleSave = async (openReplan: boolean) => {
    if (parsedStopped == null) {
      setError("Enter a valid timestamp like 1:20, 1:20:30, or 80m.");
      return;
    }
    if (parsedTotal == null || parsedTotal <= 0) {
      setError("Enter a valid lecture length like 2:02.");
      return;
    }
    if (parsedStopped > parsedTotal) {
      setError("Stopped timestamp exceeds lecture length — update the total length above first.");
      return;
    }
    try {
      setSaving(true);
      setError(null);
      await onSavePartial(task, parsedStopped, {
        newTotalSeconds: parsedTotal,
        openReplan,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to save timestamp");
    } finally {
      setSaving(false);
    }
  };

  const handleComplete = async () => {
    try {
      setSaving(true);
      await onMarkComplete(task);
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to complete lecture");
    } finally {
      setSaving(false);
    }
  };

  const pct =
    parsedStopped != null && effectiveTotalSec > 0
      ? Math.min(100, Math.round((parsedStopped / effectiveTotalSec) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-background border border-hairline rounded-lg shadow-2xl overflow-hidden text-xs">
        <div className="flex items-center justify-between px-4 py-3 border-b border-hairline bg-surface-light dark:bg-surface-dark">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-blue-500 shrink-0" />
            <div className="min-w-0">
              <div className="font-semibold text-sm truncate">Save Video Progress</div>
              <div className="text-[11px] text-muted-light dark:text-muted-dark truncate">
                {task.title}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
                Stopped at (H:MM)
              </span>
              <input
                type="text"
                value={stoppedInput}
                onChange={(e) => setStoppedInput(e.target.value)}
                placeholder="1:20"
                autoFocus
                className="w-full px-3 py-2 border border-hairline rounded bg-transparent font-mono text-sm focus:outline-none focus:border-blue-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
                Lecture length (H:MM)
              </span>
              <input
                type="text"
                value={totalInput}
                onChange={(e) => setTotalInput(e.target.value)}
                placeholder="2:02"
                className="w-full px-3 py-2 border border-hairline rounded bg-transparent font-mono text-sm focus:outline-none focus:border-blue-500"
              />
            </label>
          </div>

          {/* Progress Bar */}
          <div className="space-y-1.5">
            <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  isExceeding ? "bg-rose-500" : "bg-emerald-500"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
              <span className="text-muted-light dark:text-muted-dark">{pct}% watched</span>
              <span className="font-semibold text-foreground">
                {formatMinutesHM(remainingMin)} video left
              </span>
            </div>
          </div>

          {/* Clear carry-over math */}
          <div className="p-3 rounded border border-hairline bg-surface-light dark:bg-surface-dark space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted-light dark:text-muted-dark">Carries over (recorded)</span>
              <span className="font-mono font-bold tabular-nums">{remainingMin} min</span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-light dark:text-muted-dark">
                At {playbackSpeed}× playback speed
              </span>
              <span className="font-mono tabular-nums">~{formatMinutesHM(watchAtSpeedMin)} watching</span>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 p-2.5 rounded border border-rose-300 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-[11px]">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-hairline bg-surface-light dark:bg-surface-dark flex flex-col sm:flex-row gap-2 sm:justify-between">
          <button
            onClick={handleComplete}
            disabled={saving}
            className="flex items-center justify-center gap-1.5 px-3 py-2 border border-emerald-500/40 rounded text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-medium"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Mark Done</span>
          </button>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              onClick={() => handleSave(false)}
              disabled={saving}
              className="px-3 py-2 border border-hairline rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium"
            >
              Save {remainingMin}m left
            </button>
            <button
              onClick={() => handleSave(true)}
              disabled={saving}
              className="flex items-center justify-center gap-1.5 px-3 py-2 bg-neutral-900 text-white dark:bg-white dark:text-black rounded font-medium hover:opacity-90"
            >
              <span>Save &amp; Replan</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
