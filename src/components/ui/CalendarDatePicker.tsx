"use client";

import React, { useEffect, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { computeDeadlinePace, formatMinutesHM } from "@/domain/workload";

interface CalendarDatePickerProps {
  value?: string; // YYYY-MM-DD
  today: string; // YYYY-MM-DD
  examDate?: string; // YYYY-MM-DD
  remainingVideoMinutes?: number;
  remainingLectures?: number;
  playbackSpeed?: number;
  onChange: (nextDate: string | undefined) => void;
  label?: string;
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_HEADERS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function parseYMD(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return { year: y, month: m - 1, day: d };
}

function toYMD(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatShortDate(ymd?: string): string {
  if (!ymd) return "Set date";
  const { year, month, day } = parseYMD(ymd);
  const shortMonth = MONTH_NAMES[month]?.slice(0, 3) ?? "";
  return year !== 2026 && year !== 2027
    ? `${day} ${shortMonth} ${year}`
    : `${day} ${shortMonth}`;
}

export function CalendarDatePicker({
  value,
  today,
  examDate = "2027-02-06",
  remainingVideoMinutes,
  remainingLectures,
  playbackSpeed = 1.5,
  onChange,
}: CalendarDatePickerProps) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const initial = value || today;
  const initParsed = parseYMD(initial);
  const [viewYear, setViewYear] = useState(initParsed.year);
  const [viewMonth, setViewMonth] = useState(initParsed.month);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const target = parseYMD(value || today);
    setViewYear(target.year);
    setViewMonth(target.month);
  }, [open, value, today]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const pace =
    remainingVideoMinutes != null
      ? computeDeadlinePace({
          today,
          deadlineDate: value,
          remainingVideoMinutes,
          remainingLectures: remainingLectures ?? 0,
          playbackSpeed,
          examDate,
        })
      : null;

  const previewPace =
    open && remainingVideoMinutes != null
      ? computeDeadlinePace({
          today,
          deadlineDate: hoverDate || value,
          remainingVideoMinutes,
          remainingLectures: remainingLectures ?? 0,
          playbackSpeed,
          examDate,
        })
      : null;

  const firstDayJS = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay(); // 0=Sun
  const startOffset = firstDayJS === 0 ? 6 : firstDayJS - 1; // Mon-first
  const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const badgeClass =
    pace?.status === "overdue" || pace?.status === "past_exam"
      ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300"
      : pace?.status === "tight"
      ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : "border-hairline bg-surface-light dark:bg-surface-dark text-foreground hover:border-blue-500/50";

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          if (!open && containerRef.current) {
            const rect = containerRef.current.getBoundingClientRect();
            setOpenUp(window.innerHeight - rect.bottom < 340 && rect.top > 340);
          }
          setOpen((o) => !o);
        }}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono tabular-nums transition-colors ${badgeClass}`}
        title="Click to pick deadline from calendar"
      >
        <Calendar className="w-3 h-3 opacity-80" />
        <span className="font-semibold">{formatShortDate(value)}</span>
      </button>

      {open && (
        <div
          className={`absolute right-0 ${openUp ? "bottom-full mb-1.5" : "mt-1.5"} w-[272px] rounded-lg border border-hairline bg-background shadow-2xl z-50 p-3 text-xs space-y-2.5`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Month Header */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={prevMonth}
              className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="font-semibold text-xs">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </div>
            <button
              type="button"
              onClick={nextMonth}
              className="p-1 rounded hover:bg-neutral-100 dark:hover:bg-neutral-800"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday labels */}
          <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-medium text-muted-light dark:text-muted-dark">
            {DAY_HEADERS.map((h) => (
              <div key={h} className="py-0.5">
                {h}
              </div>
            ))}
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-0.5 text-center font-mono tabular-nums">
            {cells.map((day, idx) => {
              if (day == null) return <div key={`empty-${idx}`} />;
              const ymd = toYMD(viewYear, viewMonth, day);
              const isSelected = value === ymd;
              const isToday = today === ymd;
              const isExam = examDate === ymd;
              const isBirthday = ymd === "2026-12-25";
              const isHoliday = ymd === "2027-01-26";
              const isPast = ymd < today;

              return (
                <button
                  type="button"
                  key={ymd}
                  onMouseEnter={() => setHoverDate(ymd)}
                  onMouseLeave={() => setHoverDate(null)}
                  onClick={() => {
                    onChange(ymd);
                    setOpen(false);
                  }}
                  title={
                    isBirthday
                      ? "Dec 25 🎂 Lighter day"
                      : isExam
                      ? "GATE DA 2027 Exam (provisional)"
                      : isHoliday
                      ? "Republic Day Holiday"
                      : isToday
                      ? "Today"
                      : ymd
                  }
                  className={`relative h-8 rounded text-[11px] flex items-center justify-center transition-colors ${
                    isSelected
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950 font-bold"
                      : isToday
                      ? "ring-1 ring-blue-500 text-blue-600 dark:text-blue-400 font-semibold hover:bg-blue-500/10"
                      : isExam
                      ? "ring-1 ring-rose-500 text-rose-500 font-semibold hover:bg-rose-500/10"
                      : isPast
                      ? "text-muted-light/50 dark:text-muted-dark/50 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  }`}
                >
                  <span>{day}</span>
                  {(isBirthday || isHoliday) && (
                    <span
                      className={`absolute bottom-0.5 w-1 h-1 rounded-full ${
                        isBirthday ? "bg-amber-400" : "bg-blue-400"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Auto-calculated live pace readout */}
          {previewPace && (hoverDate || value) && (
            <div className="p-2 rounded border border-hairline bg-surface-light dark:bg-surface-dark text-[10px] space-y-0.5">
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span className="text-muted-light dark:text-muted-dark">
                  Target: {formatShortDate(hoverDate || value)}
                </span>
                <span
                  className={
                    previewPace.status === "overdue" || previewPace.status === "past_exam"
                      ? "text-rose-500 font-semibold"
                      : previewPace.status === "tight"
                      ? "text-amber-500 font-semibold"
                      : "text-emerald-500 font-semibold"
                  }
                >
                  {previewPace.status === "overdue"
                    ? `${Math.abs(previewPace.daysLeft)}d overdue`
                    : previewPace.status === "done"
                    ? "Complete"
                    : `${previewPace.daysLeft}d window`}
                </span>
              </div>
              {previewPace.status !== "done" && previewPace.status !== "no_deadline" && (
                <div className="font-mono tabular-nums text-foreground">
                  ~{formatMinutesHM(previewPace.videoMinutesPerDay)}/day video{" "}
                  <span className="text-muted-light dark:text-muted-dark">
                    ({formatMinutesHM(previewPace.watchMinutesPerDay)}/day @ {playbackSpeed}×
                    {previewPace.lecturesPerDay > 0 ? ` · ${previewPace.lecturesPerDay}L/d` : ""})
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Quick presets & Clear */}
          <div className="flex items-center justify-between gap-1 pt-1 border-t border-hairline">
            <div className="flex items-center gap-1">
              {[
                { label: "Dec 24", date: "2026-12-24" },
                { label: "Dec 29", date: "2026-12-29" },
                { label: "Dec 31", date: "2026-12-31" },
              ].map((p) => (
                <button
                  type="button"
                  key={p.date}
                  onClick={() => {
                    onChange(p.date);
                    setOpen(false);
                  }}
                  className="px-1.5 py-0.5 rounded border border-hairline text-[10px] font-mono hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  {p.label}
                </button>
              ))}
            </div>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange(undefined);
                  setOpen(false);
                }}
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] text-muted-light dark:text-muted-dark hover:text-rose-500"
              >
                <X className="w-2.5 h-2.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
