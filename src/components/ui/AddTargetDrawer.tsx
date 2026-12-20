"use client";

import React, { useState, useMemo } from "react";
import { X, Plus, Video, HelpCircle, RotateCcw } from "lucide-react";
import { AppStateData } from "@/lib/api";
import { formatMinutesHM, formatTimestamp } from "@/domain/workload";
import { StudyTask, TimeBucket } from "@/domain/types";

interface AddTargetDrawerProps {
  open: boolean;
  defaultBucket: TimeBucket;
  appState: AppStateData;
  onClose: () => void;
  onCreate: (task: Partial<StudyTask>) => Promise<void>;
}

export function AddTargetDrawer({
  open,
  defaultBucket,
  appState,
  onClose,
  onCreate,
}: AddTargetDrawerProps) {
  const [kind, setKind] = useState<"lecture" | "pyq" | "revision">("lecture");
  const [bucket, setBucket] = useState<TimeBucket>(defaultBucket);
  const [subjectId, setSubjectId] = useState("subj-prob-stats");
  const [selectedLectureId, setSelectedLectureId] = useState("");
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState(45);
  const [submitting, setSubmitting] = useState(false);

  React.useEffect(() => {
    if (open) {
      setBucket(defaultBucket);
      if (defaultBucket === "night_recall") setKind("revision");
    }
  }, [open, defaultBucket]);

  // Suggest next uncompleted lectures from selected courses
  const nextLectures = useMemo(() => {
    const activeCourseIds = new Set(appState.courses.filter((c) => c.selected).map((c) => c.id));
    return (appState.lectures || [])
      .filter(
        (l) =>
          activeCourseIds.has(l.courseVariantId) &&
          !l.isCompleted &&
          l.skipStatus === "not_skipped"
      )
      .sort((a, b) => a.subjectId.localeCompare(b.subjectId) || a.ordinal - b.ordinal)
      .slice(0, 40);
  }, [appState.courses, appState.lectures]);

  // Pick first lecture by default when opening lecture tab
  React.useEffect(() => {
    if (open && !selectedLectureId && nextLectures.length > 0) {
      setSelectedLectureId(nextLectures[0].id);
    }
  }, [open, selectedLectureId, nextLectures]);

  if (!open) return null;

  const selectedLecture = nextLectures.find((l) => l.id === selectedLectureId);
  const dueErrors = (appState.errors || []).filter((e) => e.status !== "mastered");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      if (kind === "lecture" && selectedLecture) {
        const totalSec =
          selectedLecture.runtimeSeconds ?? (selectedLecture.runtimeMinutes ?? 90) * 60;
        const watched = selectedLecture.watchedSeconds ?? 0;
        const remMin = Math.max(15, Math.round((totalSec - watched) / 60));
        await onCreate({
          title: selectedLecture.title,
          type: "video",
          subjectId: selectedLecture.subjectId,
          lectureId: selectedLecture.id,
          estimatedMinutes: Math.round(totalSec / 60),
          completedMinutes: Math.round(watched / 60),
          videoTotalSeconds: totalSec,
          videoStoppedAtSeconds: watched,
          timeBucket: bucket,
          dueLocalDate: bucket === "backlog" ? undefined : appState.today,
          status: watched > 0 ? "doing" : "todo",
          priority:
            selectedLecture.subjectId === "subj-prob-stats" ||
            selectedLecture.subjectId === "subj-dbms"
              ? 1
              : 2,
          pinned: false,
          prerequisites: [],
          sourceRef: { kind: "lecture", id: selectedLecture.id },
          why:
            watched > 0
              ? `Resume from ${formatTimestamp(watched)} (${remMin}m left)`
              : "Added to today's checklist",
        });
      } else {
        const trimmed = title.trim();
        if (!trimmed) return;
        await onCreate({
          title: trimmed,
          type: kind === "pyq" ? "independent_pyq" : "revision",
          subjectId,
          estimatedMinutes: Number(minutes) || 30,
          completedMinutes: 0,
          timeBucket: bucket,
          dueLocalDate: bucket === "backlog" ? undefined : appState.today,
          status: "todo",
          priority: kind === "revision" ? 1 : 2,
          pinned: false,
          prerequisites: [],
          sourceRef: { kind: kind === "pyq" ? "pyq" : "manual" },
          why: kind === "pyq" ? "Targeted PYQ practice" : "Active recall revision",
        });
      }
      setTitle("");
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/60 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-md bg-background border border-hairline rounded-t-xl sm:rounded-lg shadow-2xl overflow-hidden text-xs max-h-[90vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-hairline bg-surface-light dark:bg-surface-dark">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Plus className="w-4 h-4 text-emerald-500" />
            <span>Add Target</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Kind Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded border border-hairline bg-surface-light dark:bg-surface-dark">
            {[
              { id: "lecture", label: "Lecture", icon: Video },
              { id: "pyq", label: "PYQs", icon: HelpCircle },
              { id: "revision", label: "Revision", icon: RotateCcw },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = kind === tab.id;
              return (
                <button
                  type="button"
                  key={tab.id}
                  onClick={() => setKind(tab.id as any)}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded font-medium transition-colors ${
                    active
                      ? "bg-solid-black text-solid-white"
                      : "text-muted-light dark:text-muted-dark hover:text-foreground"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Time Bucket Picker */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
              Place in slot
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: "morning", label: "Morning" },
                  { id: "afternoon_2_6", label: "2–6 p.m." },
                  { id: "night_recall", label: "Night 11–12" },
                  { id: "backlog", label: "Backlog" },
                ] as { id: TimeBucket; label: string }[]
              ).map((b) => (
                <button
                  type="button"
                  key={b.id}
                  onClick={() => setBucket(b.id)}
                  className={`py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                    bucket === b.id
                      ? "border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-300"
                      : "border-hairline text-muted-light dark:text-muted-dark hover:text-foreground"
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          {kind === "lecture" ? (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
                  Pick next uncompleted lecture
                </span>
                <select
                  value={selectedLectureId}
                  onChange={(e) => setSelectedLectureId(e.target.value)}
                  className="w-full p-2.5 border border-hairline rounded bg-background text-xs"
                >
                  {nextLectures.map((l) => {
                    const totalMin = Math.round(
                      (l.runtimeSeconds ?? (l.runtimeMinutes ?? 0) * 60) / 60
                    );
                    const watchedMin = Math.round((l.watchedSeconds ?? 0) / 60);
                    const remMin = Math.max(0, totalMin - watchedMin);
                    return (
                      <option key={l.id} value={l.id}>
                        {l.title} · {formatMinutesHM(remMin)} left
                        {l.isEstimated ? " (~est)" : ""}
                        {watchedMin > 0 ? ` [from ${formatTimestamp(l.watchedSeconds ?? 0)}]` : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
              {selectedLecture && (
                <div className="p-2.5 rounded border border-hairline bg-surface-light dark:bg-surface-dark text-[11px] text-muted-light dark:text-muted-dark">
                  Will preserve exact remaining video length and allow saving partial timestamps when you stop.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
                  {kind === "pyq" ? "PYQ set / topic" : "Revision focus"}
                </span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    kind === "pyq"
                      ? "e.g. P&S Bayes Theorem PYQs (8 Qs)"
                      : "e.g. Revise DBMS Normalization notes"
                  }
                  required
                  autoFocus
                  className="w-full p-2 border border-hairline rounded bg-transparent text-xs focus:outline-none focus:border-blue-500"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
                    Subject
                  </span>
                  <select
                    value={subjectId}
                    onChange={(e) => setSubjectId(e.target.value)}
                    className="w-full p-2 border border-hairline rounded bg-background text-xs"
                  >
                    {appState.subjects
                      .filter((s) => s.category !== "ese_only")
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-light dark:text-muted-dark">
                    Target minutes
                  </span>
                  <input
                    type="number"
                    min={10}
                    max={240}
                    step={5}
                    value={minutes}
                    onChange={(e) => setMinutes(Number(e.target.value))}
                    className="w-full p-2 border border-hairline rounded bg-transparent font-mono text-xs"
                  />
                </label>
              </div>

              {kind === "revision" && dueErrors.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                    Quick-fill from open Error Notebook ({dueErrors.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {dueErrors.slice(0, 4).map((err) => (
                      <button
                        type="button"
                        key={err.id}
                        onClick={() => {
                          setTitle(`Revise: ${err.source}`);
                          setSubjectId(err.subjectId);
                          setMinutes(20);
                        }}
                        className="px-2 py-1 rounded border border-hairline text-[10px] hover:bg-neutral-100 dark:hover:bg-neutral-900 truncate max-w-[180px]"
                      >
                        {err.source}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-hairline bg-surface-light dark:bg-surface-dark flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 border border-hairline rounded hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || (kind === "lecture" && !selectedLecture)}
            className="px-4 py-2 bg-neutral-900 text-white dark:bg-white dark:text-black rounded font-medium hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "Adding..." : "Add Target"}
          </button>
        </div>
      </form>
    </div>
  );
}
