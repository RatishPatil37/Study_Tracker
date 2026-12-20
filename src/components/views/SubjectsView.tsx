"use client";

import React, { useState, useMemo } from "react";
import {
  Layers,
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronRight,
  Clock,
  SkipForward,
  Edit3,
  Check,
  X,
} from "lucide-react";
import {
  AppStateData,
  selectCourseVariant,
  updateCourse,
  updateLecture,
} from "@/lib/api";
import {
  calculateSelectedWorkload,
  computeCourseProgress,
  formatMinutesHM,
  formatTimestamp,
  parseTimestampToSeconds,
} from "@/domain/workload";
import { LectureCourseVariant, LectureItem } from "@/domain/types";

interface SubjectsViewProps {
  appState: AppStateData;
  onRefresh: () => void;
  onToast?: (msg: string, opts?: { tone?: "neutral" | "success" | "error" }) => void;
}

export function SubjectsView({ appState, onRefresh, onToast }: SubjectsViewProps) {
  const { courses, lectures = [] } = appState;
  const [activeTab, setActiveTab] = useState<"gate" | "ese">("gate");
  const [expandedCourseId, setExpandedCourseId] = useState<string | null>("course-dbms-75h");
  const [editingLecId, setEditingLecId] = useState<string | null>(null);
  const [editRuntime, setEditRuntime] = useState("");
  const [editWatched, setEditWatched] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  const toast = (msg: string, tone: "neutral" | "success" | "error" = "success") => {
    if (onToast) onToast(msg, { tone });
  };

  const workload = calculateSelectedWorkload(courses as LectureCourseVariant[]);
  const gateCourses = courses.filter((c) => !c.subjectId.startsWith("subj-ese"));

  // Compute exact screenshot active-3 totals (P&S/PNC + DBMS + DWM)
  const active3Ids = new Set(["course-p-stats", "course-dbms-75h", "course-dwm"]);
  const active3Totals = useMemo(() => {
    let remMin = 0;
    let watchMin = 0;
    let hasEst = false;
    for (const c of gateCourses) {
      if (c.selected && active3Ids.has(c.id)) {
        const p = computeCourseProgress(c, lectures);
        remMin += p.remainingVideoMinutes;
        watchMin += p.watchMinutesAtSpeed;
        if (p.hasEstimated) hasEst = true;
      }
    }
    return { remMin, watchMin, hasEst };
  }, [gateCourses, lectures]);

  const handleSelectVariant = async (courseId: string, label: string) => {
    try {
      await selectCourseVariant(courseId);
      onRefresh();
      toast(`Switched active course to ${label}`);
    } catch (err: any) {
      toast(err.message || "Failed to switch course", "error");
    }
  };

  const handleCourseDeadlineChange = async (courseId: string, date: string) => {
    try {
      await updateCourse(courseId, { deadlineLocalDate: date || undefined });
      onRefresh();
      toast("Updated course deadline");
    } catch (err: any) {
      toast(err.message || "Failed to update deadline", "error");
    }
  };

  const handleToggleLectureDone = async (lec: LectureItem) => {
    try {
      setSavingId(lec.id);
      await updateLecture(lec.id, { isCompleted: !lec.isCompleted });
      onRefresh();
      toast(`${lec.title} marked ${!lec.isCompleted ? "done" : "pending"}`);
    } catch (err: any) {
      toast(err.message || "Failed to update lecture", "error");
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleLectureSkip = async (lec: LectureItem) => {
    try {
      setSavingId(lec.id);
      const next = lec.skipStatus === "not_skipped" ? "skipped_unassessed" : "not_skipped";
      await updateLecture(lec.id, { skipStatus: next });
      onRefresh();
      toast(next === "not_skipped" ? `Restored ${lec.title}` : `Skipped ${lec.title} (familiar)`);
    } catch (err: any) {
      toast(err.message || "Failed to toggle skip", "error");
    } finally {
      setSavingId(null);
    }
  };

  const startEditLecture = (lec: LectureItem) => {
    setEditingLecId(lec.id);
    setEditRuntime(formatTimestamp(lec.runtimeSeconds ?? (lec.runtimeMinutes ?? 0) * 60));
    setEditWatched(formatTimestamp(lec.watchedSeconds ?? 0));
    setEditDeadline(lec.deadlineLocalDate || "");
  };

  const saveEditLecture = async (lec: LectureItem) => {
    const rtSec = parseTimestampToSeconds(editRuntime);
    const wSec = parseTimestampToSeconds(editWatched) ?? 0;
    if (rtSec == null || rtSec <= 0) {
      toast("Invalid runtime. Use H:MM like 4:00 or 2:02.", "error");
      return;
    }
    try {
      setSavingId(lec.id);
      const isDbmsL1 = lec.courseVariantId === "course-dbms-75h" && lec.ordinal === 1;
      await updateLecture(lec.id, {
        runtimeSeconds: rtSec,
        watchedSeconds: Math.min(rtSec, Math.max(0, wSec)),
        deadlineLocalDate: editDeadline || undefined,
        isEstimated: false,
        rebalanceCourseRemaining: isDbmsL1,
      });
      setEditingLecId(null);
      onRefresh();
      toast(
        isDbmsL1
          ? `Saved DBMS L1 (${formatTimestamp(rtSec)}) & rebalanced remaining balance`
          : `Saved ${lec.title}`
      );
    } catch (err: any) {
      toast(err.message || "Failed to save lecture", "error");
    } finally {
      setSavingId(null);
    }
  };

  const eseSubjects = [
    { name: "Disaster Management (DMM)", ia: 19, needed: 61, weight: "1 (Easiest)", notes: "Needs 61/80 for 80/100" },
    { name: "Deep Learning (DL)", ia: 14, needed: 66, weight: "2 (Familiar)", notes: "Needs 66/80 for 80/100" },
    { name: "Big Data Analytics (BDA)", ia: 15, needed: 65, weight: "4 (New)", notes: "Needs 65/80 for 80/100" },
    { name: "Natural Language Processing (NLP)", ia: 18, needed: 62, weight: "2 (Easier)", notes: "Needs 62/80 for 80/100" },
    { name: "Game Theory (GT)", ia: 17, needed: 63, weight: "5 (Confusing)", notes: "Needs 63/80 · Highest ESE weight" },
  ];

  // Group alternate variants neatly by subject
  const dbmsVariants = gateCourses.filter((c) => c.subjectId === "subj-dbms");
  const calcVariants = gateCourses.filter((c) => c.subjectId === "subj-calculus");

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-hairline pb-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Subjects &amp; Lectures</h1>
          <p className="text-xs text-muted-light dark:text-muted-dark mt-0.5">
            Exact recorded time left, partial timestamps &amp; editable deadlines · 1.5× watch time shown separately
          </p>
        </div>

        <div className="flex items-center border border-hairline rounded p-0.5 text-xs bg-surface-light dark:bg-surface-dark self-start sm:self-center">
          <button
            onClick={() => setActiveTab("gate")}
            className={`px-3 py-1 rounded ${
              activeTab === "gate"
                ? "bg-solid-black text-solid-white font-medium"
                : "text-muted-light dark:text-muted-dark hover:text-foreground"
            }`}
          >
            GATE DA 2027
          </button>
          <button
            onClick={() => setActiveTab("ese")}
            className={`px-3 py-1 rounded ${
              activeTab === "ese"
                ? "bg-solid-black text-solid-white font-medium"
                : "text-muted-light dark:text-muted-dark hover:text-foreground"
            }`}
          >
            ESE Records
          </button>
        </div>
      </div>

      {activeTab === "gate" && (
        <div className="space-y-5">
          {/* Active Backlog Strip matching screenshot */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="p-3 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Active 3 Left (P&amp;S, DBMS, DWM)
              </div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {active3Totals.hasEst ? "~" : ""}
                {formatMinutesHM(active3Totals.remMin)}
              </div>
              <div className="text-[10px] text-muted-light dark:text-muted-dark">
                At 1.5×: ~{formatMinutesHM(active3Totals.watchMin)} watching
              </div>
            </div>

            <div className="p-3 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Total Selected Plan
              </div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {workload.totalSourceHours}h
              </div>
              <div className="text-[10px] text-muted-light dark:text-muted-dark">
                Raw recorded ({workload.activeCourseCount} courses)
              </div>
            </div>

            <div className="p-3 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Watch Time @ 1.5×
              </div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                ~{workload.totalWatchHoursAtSpeed}h
              </div>
              <div className="text-[10px] text-muted-light dark:text-muted-dark">
                Before pauses, notes &amp; practice
              </div>
            </div>

            <div className="p-3 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark">
              <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                Realistic Study Budget
              </div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {workload.totalEffectiveHours}h
              </div>
              <div className="text-[10px] text-muted-light dark:text-muted-dark">
                Includes pauses, notes &amp; PYQs
              </div>
            </div>
          </div>

          {workload.warnings.length > 0 && (
            <div className="p-3 rounded border border-rose-500/40 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-300">
              {workload.warnings[0]}
            </div>
          )}

          {/* Compact Variant Selectors (DBMS + Calculus) — Persisted to /api/courses */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-hairline bg-background space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-rose-500" />
                  <span>DBMS Variant</span>
                </span>
                <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark">
                  Persisted
                </span>
              </div>
              <div className="space-y-1.5">
                {dbmsVariants.map((v) => (
                  <label key={v.id} className="flex items-center gap-2 cursor-pointer text-[11px]">
                    <input
                      type="radio"
                      name="dbms_variant"
                      checked={v.selected}
                      onChange={() => handleSelectVariant(v.id, v.label)}
                      className="accent-emerald-500"
                    />
                    <span className={v.selected ? "font-semibold text-foreground" : "text-muted-light dark:text-muted-dark"}>
                      {v.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-lg border border-hairline bg-background space-y-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-500" />
                  <span>Calculus Variant (&lt;5 marks avg)</span>
                </span>
                <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark">
                  Persisted
                </span>
              </div>
              <div className="space-y-1.5">
                {calcVariants.map((v) => (
                  <label key={v.id} className="flex items-center gap-2 cursor-pointer text-[11px]">
                    <input
                      type="radio"
                      name="calc_variant"
                      checked={v.selected}
                      onChange={() => handleSelectVariant(v.id, v.label)}
                      className="accent-emerald-500"
                    />
                    <span className={v.selected ? "font-semibold text-foreground" : "text-muted-light dark:text-muted-dark"}>
                      {v.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Expandable Course -> Lecture Accordion */}
          <div className="space-y-2.5">
            {gateCourses
              .filter((c) => c.selected)
              .map((course) => {
                const progress = computeCourseProgress(course, lectures);
                const courseLecs = lectures
                  .filter((l) => l.courseVariantId === course.id)
                  .sort((a, b) => a.ordinal - b.ordinal);
                const isExpanded = expandedCourseId === course.id;
                const isWeak =
                  course.subjectId === "subj-prob-stats" || course.subjectId === "subj-dbms";
                const donePct =
                  progress.totalLectures > 0
                    ? Math.round(
                        ((progress.doneLectures + progress.skippedLectures) /
                          progress.totalLectures) *
                          100
                      )
                    : 0;

                return (
                  <div
                    key={course.id}
                    className="border border-hairline rounded-lg overflow-hidden bg-background"
                  >
                    <div
                      onClick={() => setExpandedCourseId(isExpanded ? null : course.id)}
                      className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60 transition-colors"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 mt-0.5 text-muted-light dark:text-muted-dark shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 mt-0.5 text-muted-light dark:text-muted-dark shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold">{course.label}</span>
                            {isWeak && (
                              <span className="px-1.5 py-px text-[9px] font-mono rounded border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300">
                                Weak
                              </span>
                            )}
                            {progress.hasEstimated && (
                              <span className="px-1.5 py-px text-[9px] font-mono rounded border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                ~est
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-light dark:text-muted-dark mt-0.5 font-mono tabular-nums">
                            {progress.doneLectures}/{progress.totalLectures} done
                            {progress.skippedLectures > 0
                              ? ` · ${progress.skippedLectures} skipped`
                              : ""}
                            {" · "}
                            {progress.remainingRangeLabel}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-between sm:justify-end gap-4 pl-6 sm:pl-0 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="date"
                          value={course.deadlineLocalDate || ""}
                          onChange={(e) => handleCourseDeadlineChange(course.id, e.target.value)}
                          className="px-2 py-1 rounded border border-hairline bg-transparent font-mono text-[10px] text-muted-light dark:text-muted-dark hover:text-foreground"
                          title="Editable course deadline"
                        />
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-xs font-bold">
                            {progress.hasEstimated ? "~" : ""}
                            {formatMinutesHM(progress.remainingVideoMinutes)} left
                          </div>
                          <div className="text-[10px] text-muted-light dark:text-muted-dark">
                            {progress.playbackSpeed}×: ~{formatMinutesHM(progress.watchMinutesAtSpeed)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Hairline completion bar */}
                    <div className="h-[2px] w-full bg-neutral-200 dark:bg-neutral-800">
                      <div className="h-full bg-emerald-500" style={{ width: `${donePct}%` }} />
                    </div>

                    {isExpanded && (
                      <div className="divide-y divide-hairline text-xs max-h-96 overflow-y-auto">
                        {course.id === "course-dbms-75h" && (
                          <div className="px-3.5 py-2 bg-amber-500/5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                            <span>
                              Tip: Edit <strong>DBMS L1</strong> runtime below to auto-recalculate the exact balance out of 75h.
                            </span>
                            {courseLecs[0] && (
                              <button
                                onClick={() => startEditLecture(courseLecs[0])}
                                className="px-2 py-0.5 rounded border border-amber-500/40 font-medium shrink-0 hover:bg-amber-500/15"
                              >
                                Edit L1 runtime
                              </button>
                            )}
                          </div>
                        )}

                        {courseLecs.length === 0 ? (
                          <div className="px-4 py-4 text-muted-light dark:text-muted-dark">
                            No individual lectures seeded for this variant.
                          </div>
                        ) : (
                          courseLecs.map((lec) => {
                            const isEditing = editingLecId === lec.id;
                            const totalSec = lec.runtimeSeconds ?? (lec.runtimeMinutes ?? 0) * 60;
                            const watchedSec = lec.watchedSeconds ?? 0;
                            const remMin = Math.max(0, Math.round((totalSec - watchedSec) / 60));
                            const isSkipped = lec.skipStatus !== "not_skipped";

                            if (isEditing) {
                              return (
                                <div
                                  key={lec.id}
                                  className="px-3.5 py-2.5 bg-surface-light dark:bg-surface-dark flex flex-wrap items-end gap-2.5"
                                >
                                  <div className="font-semibold text-xs w-full sm:w-auto mr-2">
                                    Editing {lec.title}
                                  </div>
                                  <label className="space-y-0.5">
                                    <span className="text-[10px] text-muted-light dark:text-muted-dark">
                                      Length (H:MM)
                                    </span>
                                    <input
                                      type="text"
                                      value={editRuntime}
                                      onChange={(e) => setEditRuntime(e.target.value)}
                                      className="block w-20 px-2 py-1 border border-hairline rounded bg-background font-mono text-xs"
                                    />
                                  </label>
                                  <label className="space-y-0.5">
                                    <span className="text-[10px] text-muted-light dark:text-muted-dark">
                                      Watched (H:MM)
                                    </span>
                                    <input
                                      type="text"
                                      value={editWatched}
                                      onChange={(e) => setEditWatched(e.target.value)}
                                      className="block w-20 px-2 py-1 border border-hairline rounded bg-background font-mono text-xs"
                                    />
                                  </label>
                                  <label className="space-y-0.5">
                                    <span className="text-[10px] text-muted-light dark:text-muted-dark">
                                      Deadline
                                    </span>
                                    <input
                                      type="date"
                                      value={editDeadline}
                                      onChange={(e) => setEditDeadline(e.target.value)}
                                      className="block px-2 py-1 border border-hairline rounded bg-background font-mono text-xs"
                                    />
                                  </label>
                                  <div className="flex items-center gap-1">
                                    <button
                                      onClick={() => saveEditLecture(lec)}
                                      disabled={savingId === lec.id}
                                      className="p-1.5 rounded bg-emerald-600 text-white hover:opacity-90"
                                      title="Save"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={() => setEditingLecId(null)}
                                      className="p-1.5 rounded border border-hairline"
                                      title="Cancel"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={lec.id}
                                className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-neutral-50 dark:hover:bg-neutral-900/50"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <button
                                    onClick={() => handleToggleLectureDone(lec)}
                                    disabled={savingId === lec.id}
                                    className="shrink-0"
                                    aria-label={`Toggle ${lec.title} done`}
                                  >
                                    {lec.isCompleted ? (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                                    ) : (
                                      <Circle className="w-4 h-4 text-neutral-400 dark:text-neutral-600 hover:text-emerald-500" />
                                    )}
                                  </button>
                                  <span
                                    className={`truncate ${
                                      lec.isCompleted || isSkipped
                                        ? "line-through text-muted-light dark:text-muted-dark"
                                        : "font-medium"
                                    }`}
                                  >
                                    {lec.title}
                                  </span>
                                  {isSkipped && (
                                    <span className="px-1.5 py-px text-[9px] font-mono rounded bg-neutral-200 dark:bg-neutral-800 text-muted-light dark:text-muted-dark">
                                      Skipped
                                    </span>
                                  )}
                                  {watchedSec > 0 && !lec.isCompleted && (
                                    <span className="px-1.5 py-px text-[9px] font-mono rounded border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300 tabular-nums">
                                      {formatTimestamp(watchedSec)} / {formatTimestamp(totalSec)}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono tabular-nums text-[11px] text-muted-light dark:text-muted-dark">
                                    {lec.isEstimated ? "~" : ""}
                                    {lec.isCompleted || isSkipped
                                      ? formatTimestamp(totalSec)
                                      : `${formatMinutesHM(remMin)} left`}
                                  </span>
                                  <button
                                    onClick={() => handleToggleLectureSkip(lec)}
                                    className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 text-muted-light dark:text-muted-dark hover:text-foreground"
                                    title={isSkipped ? "Unskip lecture" : "Skip (familiar topic)"}
                                  >
                                    <SkipForward className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => startEditLecture(lec)}
                                    className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 text-muted-light dark:text-muted-dark hover:text-foreground"
                                    title="Edit runtime, timestamp, or deadline"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {activeTab === "ese" && (
        <div className="space-y-4">
          <div className="p-3.5 border border-hairline rounded-lg bg-surface-light dark:bg-surface-dark text-xs text-muted-light dark:text-muted-dark">
            Historical / semester exam records (80/100 target). GATE preparation takes priority now that the Nov 16–27 ESE window has passed.
          </div>

          <div className="border border-hairline rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[560px]">
              <thead className="bg-surface-light dark:bg-surface-dark border-b border-hairline text-muted-light dark:text-muted-dark uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-3">Subject</th>
                  <th className="p-3">IA Marks</th>
                  <th className="p-3">Sem Needed</th>
                  <th className="p-3">Weight</th>
                  <th className="p-3">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {eseSubjects.map((s) => (
                  <tr key={s.name} className="hover:bg-neutral-50 dark:hover:bg-neutral-900">
                    <td className="p-3 font-semibold">{s.name}</td>
                    <td className="p-3 font-mono tabular-nums">{s.ia} / 20</td>
                    <td className="p-3 font-mono tabular-nums font-semibold">{s.needed} / 80</td>
                    <td className="p-3 font-mono text-[11px]">{s.weight}</td>
                    <td className="p-3 text-[11px] text-muted-light dark:text-muted-dark">{s.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
