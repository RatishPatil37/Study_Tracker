"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  CheckCircle2,
  Circle,
  Play,
  Plus,
  Lock,
  Clock,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  RotateCcw,
  RefreshCw,
  MoveRight,
  Edit3,
  AlertTriangle,
  Sun,
  Sunset,
  Moon,
} from "lucide-react";
import {
  AppStateData,
  commitSchedulePlan,
  controlSession,
  createTask,
  previewSchedulePlan,
  updateTask,
  updateTimeBlocks,
} from "@/lib/api";
import { diffDaysIST, formatDisplayDateIST } from "@/domain/dates";
import { formatMinutesHM, formatTimestamp } from "@/domain/workload";
import { PlanPreview, StudyTask, TimeBucket } from "@/domain/types";
import { AddTargetDrawer } from "@/components/ui/AddTargetDrawer";
import { ReplanDiffModal } from "@/components/ui/ReplanDiffModal";

interface TodayViewProps {
  appState: AppStateData;
  onRefresh: () => void;
  onNavigate: (tab: string) => void;
  onOpenTimestamp: (task: StudyTask) => void;
  onToast: (
    msg: string,
    opts?: { tone?: "neutral" | "success" | "error"; actionLabel?: string; onAction?: () => void }
  ) => void;
}

export function TodayView({
  appState,
  onRefresh,
  onNavigate,
  onOpenTimestamp,
  onToast,
}: TodayViewProps) {
  const { today, tasks, assignments, readiness, timeBlocks, errors, profile } = appState;

  const [addOpen, setAddOpen] = useState(false);
  const [addBucket, setAddBucket] = useState<TimeBucket>("morning");
  const [moveMenuTaskId, setMoveMenuTaskId] = useState<string | null>(null);
  const [backlogExpanded, setBacklogExpanded] = useState(false);
  const [editingSmartSight, setEditingSmartSight] = useState(false);
  const [ssStart, setSsStart] = useState(timeBlocks?.smartSightStart || "21:30");
  const [ssEnd, setSsEnd] = useState(timeBlocks?.smartSightEnd || "23:00");
  const [ssMinutes, setSsMinutes] = useState(timeBlocks?.smartSightMinutes || 90);
  const [replanPreview, setReplanPreview] = useState<PlanPreview | null>(null);
  const [replanLoading, setReplanLoading] = useState(false);

  const examDateStr = profile?.targetExamDate || "2027-02-06";
  const daysLeft = Math.max(0, diffDaysIST(today, examDateStr));

  // Keyboard shortcuts: N -> add target, R -> preview replan
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setAddBucket("morning");
        setAddOpen(true);
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        handleOpenReplan();
      } else if (e.key === "Escape") {
        setMoveMenuTaskId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Partition active tasks cleanly into Morning / 2-6 p.m. / Night Recall / Backlog
  const { morningTasks, afternoonTasks, nightTasks, backlogTasks } = useMemo(() => {
    const morning: StudyTask[] = [];
    const afternoon: StudyTask[] = [];
    const night: StudyTask[] = [];
    const backlog: StudyTask[] = [];

    const todayAssignedIds = new Set(
      assignments.filter((a) => a.localDate === today).map((a) => a.taskId)
    );

    const active = tasks.filter(
      (t) => t.status !== "canceled" && !t.isBlockedCommitment
    );

    for (const t of active) {
      // Completed tasks stay visible inside today's checklist if due today or touched today
      const isDueToday = t.dueLocalDate === today;
      const isOverdue = Boolean(t.dueLocalDate && t.dueLocalDate < today && t.status !== "done");
      const isAssignedToday = todayAssignedIds.has(t.id);

      if (t.status === "done" && !isDueToday && !isAssignedToday) {
        continue;
      }

      if (t.timeBucket === "backlog" || isOverdue) {
        if (t.status !== "done") backlog.push(t);
        continue;
      }

      if (isDueToday || isAssignedToday || t.timeBucket === "morning" || t.timeBucket === "afternoon_2_6" || t.timeBucket === "night_recall") {
        // Skip future due dates explicitly set after today
        if (t.dueLocalDate && t.dueLocalDate > today) continue;

        const bucket =
          t.timeBucket ||
          (t.type === "revision" || t.type === "notes"
            ? "night_recall"
            : t.type === "mock" || t.type === "analysis"
            ? "afternoon_2_6"
            : "morning");

        if (bucket === "morning") morning.push(t);
        else if (bucket === "afternoon_2_6") afternoon.push(t);
        else if (bucket === "night_recall") night.push(t);
        else backlog.push(t);
      } else if (t.status !== "done" && !t.dueLocalDate) {
        backlog.push(t);
      }
    }

    const byDoneThenPriority = (a: StudyTask, b: StudyTask) => {
      if ((a.status === "done") !== (b.status === "done")) {
        return a.status === "done" ? 1 : -1;
      }
      return a.priority - b.priority || a.title.localeCompare(b.title);
    };

    return {
      morningTasks: morning.sort(byDoneThenPriority),
      afternoonTasks: afternoon.sort(byDoneThenPriority),
      nightTasks: night.sort(byDoneThenPriority),
      backlogTasks: backlog.sort(byDoneThenPriority),
    };
  }, [tasks, assignments, today]);

  const getTaskRemainingMin = (t: StudyTask): number => {
    if (t.status === "done") return 0;
    if (t.videoTotalSeconds && t.videoTotalSeconds > 0 && t.videoStoppedAtSeconds != null) {
      return Math.max(0, Math.round((t.videoTotalSeconds - t.videoStoppedAtSeconds) / 60));
    }
    return Math.max(0, t.estimatedMinutes - t.completedMinutes);
  };

  const sumRemaining = (list: StudyTask[]) =>
    list.reduce((acc, t) => acc + getTaskRemainingMin(t), 0);

  const morningMin = sumRemaining(morningTasks);
  const afternoonMin = sumRemaining(afternoonTasks);
  const nightMin = sumRemaining(nightTasks);
  const backlogMin = sumRemaining(backlogTasks);
  const totalTodayPlanned = morningMin + afternoonMin + nightMin;
  const totalTodayBudget =
    (timeBlocks?.morningMinutes ?? 150) +
    (timeBlocks?.afternoonMinutes ?? 240) +
    (timeBlocks?.nightRecallMinutes ?? 60);

  const dueErrors = (errors || []).filter(
    (e) => e.status !== "mastered" && e.nextReviewDate <= today
  );

  // Upcoming milestones strictly AFTER or ON today (with exact sprint deadlines)
  const upcomingMilestones = [
    { date: "2026-12-24", label: "P&S / PNC done", color: "bg-emerald-500" },
    { date: "2026-12-25", label: "Birthday · lighter day", color: "bg-amber-400" },
    { date: "2026-12-29", label: "DBMS (21L/75h) done", color: "bg-blue-500" },
    { date: "2026-12-31", label: "DWM (10h) done", color: "bg-violet-500" },
    { date: "2027-01-11", label: "College resumes", color: "bg-teal-500" },
    { date: "2027-01-26", label: "Republic Day", color: "bg-sky-500" },
    { date: examDateStr, label: "GATE DA 2027", color: "bg-rose-500" },
  ].filter((m) => m.date >= today);

  // Handlers
  const handleToggleDone = async (task: StudyTask) => {
    const prevStatus = task.status;
    const prevCompleted = task.completedMinutes;
    const nextStatus = task.status === "done" ? "todo" : "done";
    try {
      await updateTask(task.id, {
        status: nextStatus,
        completedMinutes: nextStatus === "done" ? task.estimatedMinutes : 0,
      });
      onRefresh();
      onToast(
        nextStatus === "done" ? `Completed: ${task.title}` : `Reopened: ${task.title}`,
        {
          tone: "success",
          actionLabel: "Undo",
          onAction: async () => {
            await updateTask(task.id, { status: prevStatus, completedMinutes: prevCompleted });
            onRefresh();
          },
        }
      );
    } catch (err: any) {
      onToast(err.message || "Failed to update task", { tone: "error" });
    }
  };

  const handleStartOrResume = async (task: StudyTask) => {
    try {
      await controlSession("start", { taskId: task.id });
      onRefresh();
      const resumed = (task.videoStoppedAtSeconds ?? 0) > 0;
      onToast(
        resumed
          ? `Resumed ${task.title} from ${formatTimestamp(task.videoStoppedAtSeconds ?? 0)}`
          : `Timer started: ${task.title}`,
        { tone: "success" }
      );
    } catch (err: any) {
      onToast(err.message || "Could not start timer", { tone: "error" });
    }
  };

  const handleMove = async (
    task: StudyTask,
    dest: { timeBucket: TimeBucket; dueLocalDate?: string; label: string }
  ) => {
    const prevBucket = task.timeBucket;
    const prevDue = task.dueLocalDate;
    setMoveMenuTaskId(null);
    try {
      await updateTask(task.id, {
        timeBucket: dest.timeBucket,
        dueLocalDate: dest.dueLocalDate,
      });
      onRefresh();
      onToast(`Moved "${task.title}" → ${dest.label}`, {
        tone: "neutral",
        actionLabel: "Undo",
        onAction: async () => {
          await updateTask(task.id, { timeBucket: prevBucket, dueLocalDate: prevDue });
          onRefresh();
        },
      });
    } catch (err: any) {
      onToast(err.message || "Failed to move task", { tone: "error" });
    }
  };

  const handleCreateTarget = async (payload: Partial<StudyTask>) => {
    await createTask(payload);
    onRefresh();
    onToast(`Added "${payload.title}"`, { tone: "success" });
  };

  const handleAddDueReviewsToNight = async () => {
    if (dueErrors.length === 0) return;
    try {
      await createTask({
        title: `Due Error Notebook (${dueErrors.length} item${dueErrors.length === 1 ? "" : "s"})`,
        type: "revision",
        subjectId: dueErrors[0].subjectId,
        estimatedMinutes: Math.min(60, Math.max(15, dueErrors.length * 10)),
        completedMinutes: 0,
        timeBucket: "night_recall",
        dueLocalDate: today,
        status: "todo",
        priority: 1,
        pinned: false,
        prerequisites: [],
        why: "Pulled from Error Notebook spaced repetition queue",
      });
      onRefresh();
      onToast("Added due reviews to Night Recall", { tone: "success" });
    } catch (err: any) {
      onToast(err.message || "Failed to add reviews", { tone: "error" });
    }
  };

  const handleSaveSmartSight = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateTimeBlocks({
        smartSightStart: ssStart,
        smartSightEnd: ssEnd,
        smartSightMinutes: Number(ssMinutes),
        smartSightEnabled: true,
      });
      setEditingSmartSight(false);
      onRefresh();
      onToast(`SmartSight blocked: ${ssStart}–${ssEnd} (${ssMinutes}m)`, { tone: "success" });
    } catch (err: any) {
      onToast(err.message || "Failed to save SmartSight slot", { tone: "error" });
    }
  };

  const handleOpenReplan = async () => {
    try {
      setReplanLoading(true);
      const preview = await previewSchedulePlan();
      setReplanPreview(preview);
    } catch (err: any) {
      onToast(err.message || "Failed to preview replan", { tone: "error" });
    } finally {
      setReplanLoading(false);
    }
  };

  const handleCommitReplan = async () => {
    if (!replanPreview) return;
    try {
      setReplanLoading(true);
      await commitSchedulePlan(replanPreview);
      const committedVersion = replanPreview.planVersion;
      setReplanPreview(null);
      onRefresh();
      onToast(`Committed plan v${committedVersion}`, { tone: "success" });
    } catch (err: any) {
      onToast(err.message || "Failed to commit plan", { tone: "error" });
    } finally {
      setReplanLoading(false);
    }
  };

  const renderTaskRow = (task: StudyTask) => {
    const isDone = task.status === "done";
    const isWeak = task.subjectId === "subj-prob-stats" || task.subjectId === "subj-dbms";
    const hasPartial =
      task.type === "video" &&
      (task.videoStoppedAtSeconds ?? 0) > 0 &&
      !isDone;
    const remMin = getTaskRemainingMin(task);
    const totalSec = task.videoTotalSeconds ?? task.estimatedMinutes * 60;
    const isMenuOpen = moveMenuTaskId === task.id;
    const isActiveTimer = appState.activeSession?.taskId === task.id;

    return (
      <div
        key={task.id}
        className={`relative flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors ${
          isActiveTimer
            ? "bg-emerald-500/5"
            : "hover:bg-neutral-50 dark:hover:bg-neutral-900/60"
        }`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
          <button
            onClick={() => handleToggleDone(task)}
            className="mt-0.5 sm:mt-0 shrink-0 focus:outline-none"
            aria-label={isDone ? `Mark ${task.title} incomplete` : `Mark ${task.title} done`}
          >
            {isDone ? (
              <CheckCircle2 className="w-[18px] h-[18px] text-emerald-500" />
            ) : (
              <Circle className="w-[18px] h-[18px] text-neutral-400 dark:text-neutral-600 hover:text-emerald-500" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-xs font-medium ${
                  isDone ? "line-through text-muted-light dark:text-muted-dark" : ""
                }`}
              >
                {task.title}
              </span>
              {isWeak && !isDone && (
                <span className="px-1.5 py-px text-[9px] font-mono rounded border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300">
                  Weak
                </span>
              )}
              {hasPartial && (
                <span className="px-1.5 py-px text-[9px] font-mono rounded border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 tabular-nums">
                  {formatTimestamp(task.videoStoppedAtSeconds ?? 0)} / {formatTimestamp(totalSec)}
                </span>
              )}
              {isActiveTimer && (
                <span className="px-1.5 py-px text-[9px] font-mono rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                  Running
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-muted-light dark:text-muted-dark mt-0.5 tabular-nums font-mono">
              <span>{isDone ? "Done" : `${formatMinutesHM(remMin)} left`}</span>
              <span>·</span>
              <span className="font-sans capitalize">{task.type.replace("_", " ")}</span>
              {task.dueLocalDate && task.dueLocalDate < today && !isDone && (
                <>
                  <span>·</span>
                  <span className="font-sans text-rose-500">Overdue</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Inline Actions: Start/Resume, Timestamp (videos), Done/Move */}
        <div className="flex items-center gap-1.5 shrink-0 pl-7 sm:pl-0">
          {!isDone && (
            <>
              <button
                onClick={() => handleStartOrResume(task)}
                className="flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded border border-hairline hover:bg-emerald-500/10 hover:border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium transition-colors"
                title={hasPartial ? "Resume from saved timestamp" : "Start session timer"}
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{hasPartial ? "Resume" : "Start"}</span>
              </button>

              {task.type === "video" && (
                <button
                  onClick={() => onOpenTimestamp(task)}
                  className="flex items-center gap-1 px-2 py-1.5 sm:py-1 rounded border border-hairline hover:bg-blue-500/10 hover:border-blue-500/40 text-blue-600 dark:text-blue-300 text-[11px]"
                  title="Save partial video timestamp"
                >
                  <Clock className="w-3 h-3" />
                  <span className="hidden sm:inline">Timestamp</span>
                </button>
              )}

              <button
                onClick={() => handleToggleDone(task)}
                className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded border border-hairline hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] text-muted-light dark:text-muted-dark hover:text-foreground"
                title="Mark done"
              >
                <span>Done</span>
              </button>
            </>
          )}

          {/* Move popover */}
          <div className="relative">
            <button
              onClick={() => setMoveMenuTaskId(isMenuOpen ? null : task.id)}
              className="flex items-center gap-1 px-2 py-1.5 sm:py-1 rounded border border-hairline hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] text-muted-light dark:text-muted-dark hover:text-foreground"
              aria-label={`Move ${task.title}`}
            >
              <MoveRight className="w-3 h-3" />
              <span className="hidden sm:inline">Move</span>
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 mt-1 w-44 rounded-md border border-hairline bg-background shadow-xl z-30 py-1 text-[11px]">
                {[
                  { label: "Morning", timeBucket: "morning" as TimeBucket, dueLocalDate: today },
                  {
                    label: "2–6 p.m.",
                    timeBucket: "afternoon_2_6" as TimeBucket,
                    dueLocalDate: today,
                  },
                  {
                    label: "Night Recall (11–12)",
                    timeBucket: "night_recall" as TimeBucket,
                    dueLocalDate: today,
                  },
                  {
                    label: "Tomorrow",
                    timeBucket: task.timeBucket || "morning",
                    dueLocalDate: new Intl.DateTimeFormat("en-CA", {
                      timeZone: "Asia/Kolkata",
                    }).format(new Date(new Date(`${today}T12:00:00+05:30`).getTime() + 86400000)),
                  },
                  { label: "Backlog", timeBucket: "backlog" as TimeBucket, dueLocalDate: undefined },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    onClick={() => handleMove(task, opt)}
                    className="w-full text-left px-3 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between"
                  >
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderBucket = (params: {
    id: TimeBucket;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    items: StudyTask[];
    usedMinutes: number;
    budgetMinutes: number;
    extraAction?: React.ReactNode;
  }) => {
    const pct =
      params.budgetMinutes > 0
        ? Math.min(100, Math.round((params.usedMinutes / params.budgetMinutes) * 100))
        : 0;
    const isOver = params.usedMinutes > params.budgetMinutes;

    return (
      <section className="border border-hairline rounded-lg overflow-hidden bg-background">
        <div className="px-3.5 py-2.5 bg-surface-light dark:bg-surface-dark border-b border-hairline">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {params.icon}
              <h2 className="text-xs font-bold uppercase tracking-wider">{params.title}</h2>
              <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark tabular-nums hidden sm:inline">
                {params.subtitle}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  isOver ? "text-rose-500 font-semibold" : "text-muted-light dark:text-muted-dark"
                }`}
              >
                {formatMinutesHM(params.usedMinutes)} / {formatMinutesHM(params.budgetMinutes)}
              </span>
              {params.extraAction}
              <button
                onClick={() => {
                  setAddBucket(params.id);
                  setAddOpen(true);
                }}
                className="flex items-center gap-1 px-2 py-1 rounded border border-hairline bg-background hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] font-medium"
              >
                <Plus className="w-3 h-3 text-emerald-500" />
                <span className="hidden sm:inline">Add target</span>
              </button>
            </div>
          </div>

          {/* 3px hairline budget bar */}
          <div className="mt-2 h-[3px] w-full bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all ${
                isOver ? "bg-rose-500" : pct > 90 ? "bg-amber-500" : "bg-blue-500"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {params.items.length === 0 ? (
          <div className="px-4 py-5 text-xs text-muted-light dark:text-muted-dark flex items-center justify-between">
            <span>No tasks in {params.title}.</span>
            <button
              onClick={() => {
                setAddBucket(params.id);
                setAddOpen(true);
              }}
              className="text-blue-500 hover:underline font-medium"
            >
              + Add target
            </button>
          </div>
        ) : (
          <div className="divide-y divide-hairline">{params.items.map(renderTaskRow)}</div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-5">
      {/* Compact Header: Date, Exam Countdown, Time Today & Backlog Chip */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-hairline">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl md:text-2xl font-bold tracking-tight">Today</h1>
            <span className="text-sm md:text-base font-mono font-semibold text-foreground tabular-nums">
              {formatDisplayDateIST(today)}
            </span>
            <span className="px-2 py-0.5 rounded-full border border-hairline bg-surface-light dark:bg-surface-dark text-[11px] font-mono tabular-nums">
              {daysLeft}d to GATE DA
            </span>
          </div>
          <p className="text-xs text-muted-light dark:text-muted-dark tabular-nums">
            <span className="font-semibold text-foreground">
              {formatMinutesHM(totalTodayPlanned)}
            </span>{" "}
            planned / {formatMinutesHM(totalTodayBudget)} budget
            {timeBlocks?.smartSightEnabled && (
              <span>
                {" "}
                · SmartSight{" "}
                <span className="font-mono">
                  {timeBlocks.smartSightStart}–{timeBlocks.smartSightEnd}
                </span>{" "}
                blocked
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {backlogTasks.length > 0 && (
            <button
              onClick={() => setBacklogExpanded(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-medium tabular-nums"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                Backlog: {backlogTasks.length} · {formatMinutesHM(backlogMin)}
              </span>
            </button>
          )}
          <button
            onClick={handleOpenReplan}
            disabled={replanLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-hairline hover:bg-neutral-100 dark:hover:bg-neutral-900 text-xs font-medium"
            title="Preview what moves before changing anything (Shortcut: R)"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-500 ${replanLoading ? "animate-spin" : ""}`} />
            <span>Replan</span>
          </button>
          <button
            onClick={() => {
              setAddBucket("morning");
              setAddOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-neutral-900 text-white dark:bg-white dark:text-black text-xs font-medium hover:opacity-90"
            title="Add lecture, PYQ set, or revision (Shortcut: N)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add target</span>
          </button>
        </div>
      </header>

      {/* Marks-Predictive Readiness Strip (4 calm hairline readouts) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <button
          onClick={() => onNavigate("subjects")}
          className="text-left p-2.5 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
        >
          <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
            Lectures (Coverage)
          </div>
          <div className="flex items-baseline justify-between mt-0.5">
            <span className="font-mono font-bold text-base tabular-nums">
              {readiness?.lecturesDone ?? 0}/{readiness?.lecturesTotal ?? 0}
            </span>
            <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark tabular-nums">
              {readiness?.hasEstimatedRuntime ? "~" : ""}
              {formatMinutesHM(readiness?.recordedMinutesLeft ?? 0)} left
            </span>
          </div>
        </button>

        <button
          onClick={() => onNavigate("pyqs")}
          className="text-left p-2.5 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
        >
          <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
            PYQ Correct / Attempted
          </div>
          <div className="flex items-baseline justify-between mt-0.5">
            <span className="font-mono font-bold text-base tabular-nums">
              {readiness?.pyqIndependentCorrect ?? 0}/{readiness?.pyqIndependentAttempted ?? 0}
            </span>
            <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark">
              {readiness?.pyqIndependentAccuracyPercent != null
                ? `${readiness.pyqIndependentAccuracyPercent}% acc`
                : "Not logged"}
            </span>
          </div>
        </button>

        <button
          onClick={() => onNavigate("review")}
          className="text-left p-2.5 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
        >
          <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
            Reviews Due
          </div>
          <div className="flex items-baseline justify-between mt-0.5">
            <span
              className={`font-mono font-bold text-base tabular-nums ${
                (readiness?.reviewsDueToday ?? 0) > 0 ? "text-amber-500" : "text-emerald-500"
              }`}
            >
              {readiness?.reviewsDueToday ?? 0}
            </span>
            <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark">
              {readiness?.openErrorsCount ?? 0} open
            </span>
          </div>
        </button>

        <button
          onClick={() => onNavigate("mocks")}
          className="text-left p-2.5 rounded-lg border border-hairline bg-surface-light dark:bg-surface-dark hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
        >
          <div className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
            Mock Net Score
          </div>
          <div className="flex items-baseline justify-between mt-0.5">
            <span className="font-mono font-bold text-base tabular-nums">
              {readiness?.mockLatestNetScore != null
                ? `${readiness.mockLatestNetScore}/100`
                : "—"}
            </span>
            <span className="text-[10px] font-mono text-muted-light dark:text-muted-dark">
              Base {readiness?.mockHistoricalBaseline ?? 21}
            </span>
          </div>
        </button>
      </div>

      {/* Main Daily Checklist */}
      <div className="space-y-3.5">
        {renderBucket({
          id: "morning",
          title: "Morning",
          subtitle: "Deep study block",
          icon: <Sun className="w-3.5 h-3.5 text-amber-500" />,
          items: morningTasks,
          usedMinutes: morningMin,
          budgetMinutes: timeBlocks?.morningMinutes ?? 150,
        })}

        {renderBucket({
          id: "afternoon_2_6",
          title: "2–6 p.m.",
          subtitle: "Core lecture / mock block",
          icon: <Sunset className="w-3.5 h-3.5 text-blue-500" />,
          items: afternoonTasks,
          usedMinutes: afternoonMin,
          budgetMinutes: timeBlocks?.afternoonMinutes ?? 240,
        })}

        {/* Protected SmartSight Block (9:30 - 11:00 p.m.) */}
        <section className="rounded-lg border border-dashed border-neutral-400/60 dark:border-neutral-700 bg-surface-light/60 dark:bg-surface-dark/60 px-3.5 py-2.5 text-xs">
          {!editingSmartSight ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Lock className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                <div>
                  <span className="font-semibold">
                    {timeBlocks?.smartSightLabel || "SmartSight"} · Blocked Time
                  </span>
                  <span className="ml-2 font-mono text-[11px] text-muted-light dark:text-muted-dark tabular-nums">
                    {timeBlocks?.smartSightStart || "21:30"}–{timeBlocks?.smartSightEnd || "23:00"} (
                    {formatMinutesHM(timeBlocks?.smartSightMinutes ?? 90)})
                  </span>
                  <div className="text-[11px] text-muted-light dark:text-muted-dark">
                    Protected commitment — scheduler will never overwrite this window.
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  setSsStart(timeBlocks?.smartSightStart || "21:30");
                  setSsEnd(timeBlocks?.smartSightEnd || "23:00");
                  setSsMinutes(timeBlocks?.smartSightMinutes ?? 90);
                  setEditingSmartSight(true);
                }}
                className="self-start sm:self-center flex items-center gap-1 px-2 py-1 rounded border border-hairline hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px]"
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveSmartSight} className="flex flex-wrap items-end gap-2.5">
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                  Start
                </span>
                <input
                  type="time"
                  value={ssStart}
                  onChange={(e) => setSsStart(e.target.value)}
                  className="block px-2 py-1 border border-hairline rounded bg-background font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                  End
                </span>
                <input
                  type="time"
                  value={ssEnd}
                  onChange={(e) => setSsEnd(e.target.value)}
                  className="block px-2 py-1 border border-hairline rounded bg-background font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-muted-light dark:text-muted-dark">
                  Minutes
                </span>
                <input
                  type="number"
                  min={15}
                  max={360}
                  step={15}
                  value={ssMinutes}
                  onChange={(e) => setSsMinutes(Number(e.target.value))}
                  className="block w-20 px-2 py-1 border border-hairline rounded bg-background font-mono text-xs"
                />
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="px-3 py-1 rounded bg-neutral-900 text-white dark:bg-white dark:text-black text-[11px] font-medium"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingSmartSight(false)}
                  className="px-2.5 py-1 rounded border border-hairline text-[11px]"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>

        {renderBucket({
          id: "night_recall",
          title: "Night Recall",
          subtitle: "11:00 p.m.–12:00 a.m. · GATE DA revision",
          icon: <Moon className="w-3.5 h-3.5 text-indigo-400" />,
          items: nightTasks,
          usedMinutes: nightMin,
          budgetMinutes: timeBlocks?.nightRecallMinutes ?? 60,
          extraAction:
            dueErrors.length > 0 ? (
              <button
                onClick={handleAddDueReviewsToNight}
                className="flex items-center gap-1 px-2 py-1 rounded border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-medium"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Pull {dueErrors.length} due</span>
              </button>
            ) : undefined,
        })}
      </div>

      {/* Collapsible Backlog Drawer (only shows unscheduled/overdue/carried-over work) */}
      <section className="border border-hairline rounded-lg overflow-hidden bg-background">
        <button
          onClick={() => setBacklogExpanded(!backlogExpanded)}
          className="w-full px-3.5 py-2.5 bg-surface-light dark:bg-surface-dark flex items-center justify-between text-xs hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
        >
          <div className="flex items-center gap-2">
            {backlogExpanded ? (
              <ChevronDown className="w-3.5 h-3.5 text-muted-light dark:text-muted-dark" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-muted-light dark:text-muted-dark" />
            )}
            <span className="font-bold uppercase tracking-wider">Backlog</span>
            <span className="font-mono text-[11px] text-muted-light dark:text-muted-dark tabular-nums">
              {backlogTasks.length} item{backlogTasks.length === 1 ? "" : "s"} ·{" "}
              {formatMinutesHM(backlogMin)}
            </span>
          </div>
          <span className="text-[11px] text-blue-500 flex items-center gap-1">
            <span>{backlogExpanded ? "Hide" : "Review"}</span>
            <ArrowRight className="w-3 h-3" />
          </span>
        </button>

        {backlogExpanded && (
          <div className="divide-y divide-hairline border-t border-hairline">
            {backlogTasks.length === 0 ? (
              <div className="px-4 py-4 text-xs text-muted-light dark:text-muted-dark">
                Zero backlog items — all carried-over work is placed.
              </div>
            ) : (
              backlogTasks.map(renderTaskRow)
            )}
          </div>
        )}
      </section>

      {/* Quiet Upcoming Countdown Rail (strictly future dates from today) */}
      {upcomingMilestones.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-light dark:text-muted-dark">
          {upcomingMilestones.map((m) => (
            <div
              key={m.date}
              className="flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-full border border-hairline bg-surface-light/60 dark:bg-surface-dark/60"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${m.color}`} />
              <span className="font-mono text-foreground">{formatDisplayDateIST(m.date)}</span>
              <span>{m.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      <AddTargetDrawer
        open={addOpen}
        defaultBucket={addBucket}
        appState={appState}
        onClose={() => setAddOpen(false)}
        onCreate={handleCreateTarget}
      />

      <ReplanDiffModal
        preview={replanPreview}
        loading={replanLoading}
        onCancel={() => setReplanPreview(null)}
        onCommit={handleCommitReplan}
      />
    </div>
  );
}
