"use client";

import React, { useEffect } from "react";
import { CheckCircle2, AlertTriangle, X, RotateCcw } from "lucide-react";

export interface ToastItem {
  id: string;
  message: string;
  tone?: "neutral" | "success" | "error";
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) =>
      setTimeout(() => onDismiss(t.id), t.actionLabel ? 6500 : 3500)
    );
    return () => timers.forEach(clearTimeout);
  }, [toasts, onDismiss]);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-20 md:bottom-5 right-3 sm:right-5 z-[60] flex flex-col gap-2 max-w-[92vw] sm:max-w-sm pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const isErr = t.tone === "error";
        const isOk = t.tone === "success";
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded border text-xs shadow-lg backdrop-blur-sm ${
              isErr
                ? "bg-rose-950/95 text-rose-50 border-rose-800"
                : isOk
                ? "bg-neutral-900/95 text-white border-emerald-700/70 dark:bg-neutral-900"
                : "bg-neutral-900/95 text-white border-neutral-700 dark:bg-neutral-900"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isErr ? (
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              ) : isOk ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : null}
              <span className="truncate">{t.message}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {t.actionLabel && t.onAction && (
                <button
                  onClick={() => {
                    t.onAction?.();
                    onDismiss(t.id);
                  }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-medium text-emerald-300"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>{t.actionLabel}</span>
                </button>
              )}
              <button
                onClick={() => onDismiss(t.id)}
                className="p-0.5 rounded hover:bg-white/10 text-neutral-400"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
