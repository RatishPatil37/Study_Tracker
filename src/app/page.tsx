"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Shell } from "@/components/layout/Shell";
import { TodayView } from "@/components/views/TodayView";
import { PlanView } from "@/components/views/PlanView";
import { SubjectsView } from "@/components/views/SubjectsView";
import { PyqView } from "@/components/views/PyqView";
import { MocksView } from "@/components/views/MocksView";
import { ReviewView } from "@/components/views/ReviewView";
import { AttendanceView } from "@/components/views/AttendanceView";
import { SettingsView } from "@/components/views/SettingsView";
import { ToastContainer, ToastItem } from "@/components/ui/Toast";
import { TimestampModal } from "@/components/ui/TimestampModal";
import { ReplanDiffModal } from "@/components/ui/ReplanDiffModal";
import {
  AppStateData,
  commitSchedulePlan,
  fetchAppState,
  previewSchedulePlan,
  saveTaskTimestamp,
  updateTask,
} from "@/lib/api";
import { formatMinutesHM } from "@/domain/workload";
import { PlanPreview, StudyTask } from "@/domain/types";

export default function HomePage() {
  const [currentTab, setCurrentTab] = useState("today");
  const [appState, setAppState] = useState<AppStateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [timestampTask, setTimestampTask] = useState<StudyTask | null>(null);
  const [timestampSuggestedSec, setTimestampSuggestedSec] = useState<number | undefined>(undefined);
  const [replanPreview, setReplanPreview] = useState<PlanPreview | null>(null);
  const [replanLoading, setReplanLoading] = useState(false);

  const pushToast = useCallback(
    (
      message: string,
      opts?: { tone?: "neutral" | "success" | "error"; actionLabel?: string; onAction?: () => void }
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, ...opts }]);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadData = async () => {
    try {
      setError(null);
      const data = await fetchAppState();
      setAppState(data);
    } catch (err: any) {
      setError(err.message || "Failed to connect to StudyOS engine");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenTimestamp = (task: StudyTask, suggestedSeconds?: number) => {
    setTimestampTask(task);
    setTimestampSuggestedSec(suggestedSeconds);
  };

  const handleSavePartial = async (
    task: StudyTask,
    stoppedAtSeconds: number,
    options?: { newTotalSeconds?: number; openReplan?: boolean }
  ) => {
    await saveTaskTimestamp(task.id, stoppedAtSeconds, {
      newTotalSeconds: options?.newTotalSeconds,
    });
    const totalSec =
      options?.newTotalSeconds ?? task.videoTotalSeconds ?? task.estimatedMinutes * 60;
    const remMin = Math.max(0, Math.round((totalSec - stoppedAtSeconds) / 60));
    await loadData();
    pushToast(`Saved timestamp — ${formatMinutesHM(remMin)} video left`, { tone: "success" });

    if (options?.openReplan) {
      setReplanLoading(true);
      try {
        const preview = await previewSchedulePlan();
        setReplanPreview(preview);
      } finally {
        setReplanLoading(false);
      }
    }
  };

  const handleMarkLectureComplete = async (task: StudyTask) => {
    await updateTask(task.id, { status: "done", completedMinutes: task.estimatedMinutes });
    await loadData();
    pushToast(`Completed: ${task.title}`, { tone: "success" });
  };

  const handleCommitReplan = async () => {
    if (!replanPreview) return;
    try {
      setReplanLoading(true);
      await commitSchedulePlan(replanPreview);
      const ver = replanPreview.planVersion;
      setReplanPreview(null);
      await loadData();
      pushToast(`Committed plan v${ver}`, { tone: "success" });
    } catch (err: any) {
      pushToast(err.message || "Failed to commit plan", { tone: "error" });
    } finally {
      setReplanLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground font-mono text-xs">
        <div className="space-y-2 text-center">
          <div className="font-bold tracking-widest uppercase">STUDYOS</div>
          <div className="text-muted-light dark:text-muted-dark animate-pulse">
            Loading today&apos;s checklist...
          </div>
        </div>
      </div>
    );
  }

  if (error || !appState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-4 text-xs font-mono">
        <div className="max-w-md w-full p-6 border border-hairline rounded bg-surface-light dark:bg-surface-dark space-y-4 text-center">
          <div className="font-bold text-sm text-rose-500">Connection Failure</div>
          <p className="text-muted-light dark:text-muted-dark leading-relaxed">{error}</p>
          <button
            onClick={loadData}
            className="px-4 py-2 bg-neutral-900 text-white dark:bg-white dark:text-black rounded font-medium text-xs hover:opacity-90"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Shell
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        appState={appState}
        onRefresh={loadData}
        onStopLectureTask={(task, elapsedSeconds) => {
          const base = task.videoStoppedAtSeconds ?? 0;
          const total = task.videoTotalSeconds ?? task.estimatedMinutes * 60;
          handleOpenTimestamp(task, Math.min(total, base + elapsedSeconds));
        }}
      >
        {currentTab === "today" && (
          <TodayView
            appState={appState}
            onRefresh={loadData}
            onNavigate={(tab) => setCurrentTab(tab)}
            onOpenTimestamp={(t) => handleOpenTimestamp(t)}
            onToast={pushToast}
          />
        )}
        {currentTab === "plan" && <PlanView appState={appState} onRefresh={loadData} />}
        {currentTab === "subjects" && (
          <SubjectsView appState={appState} onRefresh={loadData} onToast={pushToast} />
        )}
        {currentTab === "pyqs" && (
          <PyqView appState={appState} onRefresh={loadData} onToast={pushToast} />
        )}
        {currentTab === "mocks" && <MocksView appState={appState} onRefresh={loadData} />}
        {currentTab === "review" && <ReviewView appState={appState} onRefresh={loadData} />}
        {currentTab === "attendance" && <AttendanceView appState={appState} onRefresh={loadData} />}
        {currentTab === "settings" && <SettingsView appState={appState} onRefresh={loadData} />}
      </Shell>

      <TimestampModal
        task={timestampTask}
        playbackSpeed={
          timestampTask
            ? appState.courses.find((c) => c.subjectId === timestampTask.subjectId && c.selected)
                ?.playbackSpeed ?? 1.5
            : 1.5
        }
        suggestedSeconds={timestampSuggestedSec}
        onClose={() => {
          setTimestampTask(null);
          setTimestampSuggestedSec(undefined);
        }}
        onSavePartial={handleSavePartial}
        onMarkComplete={handleMarkLectureComplete}
      />

      <ReplanDiffModal
        preview={replanPreview}
        loading={replanLoading}
        onCancel={() => setReplanPreview(null)}
        onCommit={handleCommitReplan}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
