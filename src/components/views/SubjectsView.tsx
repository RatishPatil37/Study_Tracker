"use client";

import React, { useState, useMemo } from "react";
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronRight,
  SkipForward,
  Edit3,
  Check,
  X,
  Calendar,
} from "lucide-react";
import {
  AppStateData,
  updateCourse,
  updateLecture,
} from "@/lib/api";
import {
  DEC_2026_SPRINT_PLAN,
  calculateSelectedWorkload,
  computeCourseProgress,
  computeDeadlinePace,
  formatMinutesHM,
  formatTimestamp,
  parseTimestampToSeconds,
} from "@/domain/workload";
import { LectureCourseVariant, LectureItem } from "@/domain/types";
import { CalendarDatePicker } from "@/components/ui/CalendarDatePicker";

interface SubjectsViewProps {
  appState: AppStateData;
  onRefresh: () => void;
  onToast?: (msg: string, opts?: { tone?: "neutral" | "success" | "error" }) => void;
}

export function SubjectsView({ appState, onRefresh, onToast }: SubjectsViewProps) {
  const { courses, lectures = [], today, profile } = appState;
  const examDate = profile?.targetExamDate || "2027-02-06";

  const [expandedCourseId, setExpandedCourseId] = useState<string | null>("course-p-stats");
  const [showSprintPlan, setShowSprintPlan] = useState(true);
  const [editingLecId, setEditingLecId] = useState<string | null>(null);
  const [editRuntime, setEditRuntime] = useState("");
  const [editWatched, setEditWatched] = useState("");
  const [editDeadline, setEditDeadline] = useState<string | undefined>("");
  const [savingId, setSavingId] = useState<string | null>(null);

  const toast = (msg: string, tone: "neutral" | "success" | "error" = "success") => {
    if (onToast) onToast(msg, { tone });
  };

  const activeCourses = courses.filter((c) => c.selected);
  const workload = calculateSelectedWorkload(activeCourses as LectureCourseVariant[]);

  // Exact screenshot active-3 totals (P&S/PNC + DBMS + DWM)
  const active3Ids = new Set(["course-p-stats", "course-dbms-75h", "course-dwm"]);
  const active3Totals = useMemo(() => {
    let remMin = 0;
    let watchMin = 0;
    let hasEst = false;
    for (const c of activeCourses) {
      if (active3Ids.has(c.id)) {
        const p = computeCourseProgress(c, lectures);
        remMin += p.remainingVideoMinutes;
        watchMin += p.watchMinutesAtSpeed;
        if (p.hasEstimated) hasEst = true;
      }
    }
    return { remMin, watchMin, hasEst };
  }, [activeCourses, lectures]);

  const handleCourseDeadlineChange = async (course: LectureCourseVariant, date?: string) => {
    try {
      await updateCourse(course.id, { deadlineLocalDate: date || undefined });
      const progress = computeCourseProgress(course, lectures);
      const pace = computeDeadlinePace({
        today,
        deadlineDate: date,
        remainingVideoMinutes: progress.remainingVideoMinutes,
        remainingLectures: progress.remainingLectures,
        playbackSpeed: progress.playbackSpeed,
        examDate,
      });
      onRefresh();
      if (!date) {
        toast(`Cleared deadline for ${course.label}`, "neutral");
      } else if (pace.status === "overdue") {
        toast(`${course.label} deadline is in the past`, "error");
      } else {
        toast(
          `${course.label} → ${date} (~${formatMinutesHM(pace.videoMinutesPerDay)}/day video, ~${formatMinutesHM(pace.watchMinutesPerDay)}/day @ ${progress.playbackSpeed}×)`
        );
      }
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
    setEditDeadline(lec.deadlineLocalDate);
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

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-hairline pb-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Subjects &amp; Deadlines</h1>
          <p className="text-xs text-muted-light dark:text-muted-dark mt-0.5">
            Click any deadline pill to open the calendar &amp; auto-recalculate your daily pace · Fixed on DBMS 75h &amp; Calculus ≤8h
          </p>
        </div>
      </div>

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
            Total Plan Runtime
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

      {/* Dec 21–31 Sprint Roadmap Table (from user's schedule screenshot) */}
      <div className="border border-hairline rounded-lg overflow-hidden bg-background">
        <button
          onClick={() => setShowSprintPlan((s) => !s)}
          className="w-full px-3.5 py-2.5 bg-surface-light dark:bg-surface-dark flex items-center justify-between text-xs hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
        >
          <span className="flex items-center gap-2 font-bold uppercase tracking-wider">
            <Calendar className="w-3.5 h-3.5 text-blue-500" />
            <span>Dec 21–31 Sprint Schedule</span>
          </span>
          <span className="text-[11px] text-muted-light dark:text-muted-dark">
            {showSprintPlan ? "Hide" : "Show"}
          </span>
        </button>

        {showSprintPlan && (
          <div className="overflow-x-auto border-t border-hairline">
            <table className="w-full text-left text-xs min-w-[520px]">
              <thead className="bg-surface-light/60 dark:bg-surface-dark/60 border-b border-hairline text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                <tr>
                  <th className="px-3.5 py-2">Date</th>
                  <th className="px-3.5 py-2">PNC / P&amp;S target</th>
                  <th className="px-3.5 py-2">DBMS / DWM target</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {DEC_2026_SPRINT_PLAN.map((row) => {
                  const isTodayRow = row.date === today;
                  return (
                    <tr
                      key={row.date}
                      className={`${
                        isTodayRow
                          ? "bg-blue-500/10"
                          : row.isLighterDay
                          ? "bg-amber-500/5"
                          : "hover:bg-neutral-50 dark:hover:bg-neutral-900/50"
                      }`}
                    >
                      <td className="px-3.5 py-2 font-mono tabular-nums font-semibold whitespace-nowrap">
                        {row.label}
                        {isTodayRow && (
                          <span className="ml-2 px-1.5 py-px rounded bg-blue-500/20 text-blue-600 dark:text-blue-300 text-[9px] font-sans uppercase">
                            Today
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2">{row.pncTarget}</td>
                      <td className="px-3.5 py-2">{row.dbmsTarget}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Expandable Course -> Lecture Accordion with Interactive Calendar Deadline Picker */}
      <div className="space-y-2.5">
        {activeCourses.map((course) => {
          const progress = computeCourseProgress(course, lectures);
          const pace = computeDeadlinePace({
            today,
            deadlineDate: course.deadlineLocalDate,
            remainingVideoMinutes: progress.remainingVideoMinutes,
            remainingLectures: progress.remainingLectures,
            playbackSpeed: progress.playbackSpeed,
            examDate,
          });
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
              className="border border-hairline rounded-lg bg-background"
            >
              <div
                onClick={() => setExpandedCourseId(isExpanded ? null : course.id)}
                className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/60 transition-colors rounded-t-lg"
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
                    <div className="text-[11px] text-muted-light dark:text-muted-dark mt-0.5 font-mono tabular-nums flex flex-wrap items-center gap-x-1.5">
                      <span>
                        {progress.doneLectures}/{progress.totalLectures} done
                        {progress.skippedLectures > 0 ? ` · ${progress.skippedLectures} skipped` : ""}
                      </span>
                      <span>·</span>
                      <span>{progress.remainingRangeLabel}</span>
                      {pace.status !== "done" && pace.status !== "no_deadline" && (
                        <>
                          <span>·</span>
                          <span
                            className={
                              pace.status === "overdue" || pace.status === "past_exam"
                                ? "text-rose-500 font-semibold"
                                : pace.status === "tight"
                                ? "text-amber-500 font-semibold"
                                : "text-blue-500"
                            }
                          >
                            {pace.status === "overdue"
                              ? "Deadline passed"
                              : `${formatMinutesHM(pace.watchMinutesPerDay)}/d @ ${progress.playbackSpeed}× (${pace.lecturesPerDay}L/d)`}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  className="flex items-center justify-between sm:justify-end gap-3 pl-6 sm:pl-0 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <CalendarDatePicker
                    value={course.deadlineLocalDate}
                    today={today}
                    examDate={examDate}
                    remainingVideoMinutes={progress.remainingVideoMinutes}
                    remainingLectures={progress.remainingLectures}
                    playbackSpeed={progress.playbackSpeed}
                    onChange={(nextDate) => handleCourseDeadlineChange(course, nextDate)}
                  />
                  <div className="text-right font-mono tabular-nums min-w-[78px]">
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
                <div className="divide-y divide-hairline text-xs max-h-96 overflow-y-auto rounded-b-lg">
                  {course.id === "course-dbms-75h" && (
                    <div className="px-3.5 py-2 bg-amber-500/5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                      <span>
                        Edit <strong>DBMS L1</strong> runtime to auto-recalculate the exact balance out of 75h.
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

                  {courseLecs.map((lec) => {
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
                          <div className="space-y-0.5">
                            <span className="block text-[10px] text-muted-light dark:text-muted-dark">
                              Deadline
                            </span>
                            <CalendarDatePicker
                              value={editDeadline}
                              today={today}
                              examDate={examDate}
                              onChange={setEditDeadline}
                            />
                          </div>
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
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
