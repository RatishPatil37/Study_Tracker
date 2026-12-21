/**
 * StudyOS Workload, Lecture Runtime & Playback Engine
 * Pure domain logic separating:
 *   1. Recorded video time left (exact HH:MM:SS)
 *   2. Watch time at playback speed (e.g. 1.5x -> recorded / 1.5)
 *   3. Effective elapsed study time (video * multiplier, never divided by playback speed)
 */

import { DailyTimeBlockConfig, LectureCourseVariant, LectureItem, SubjectMetadata } from "./types";

export const DEFAULT_TIME_BLOCKS: DailyTimeBlockConfig = {
  morningMinutes: 150, // 2h 30m
  afternoonMinutes: 240, // 2:00 - 6:00 p.m. (4h)
  nightRecallMinutes: 60, // 11:00 p.m. - 12:00 a.m. (1h GATE DA revision)
  smartSightStart: "21:30", // 9:30 p.m.
  smartSightEnd: "23:00", // 11:00 p.m.
  smartSightMinutes: 90, // 1h 30m blocked
  smartSightLabel: "SmartSight",
  smartSightEnabled: true,
};

export interface SeedCourseDef {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  category: "gate_core" | "gate_general" | "ese_only";
  baseline: "weak" | "neutral" | "prior_knowledge";
  lecturesCount: number | null;
  sourceRuntimeHours: number;
  effectiveMultiplier: number;
  estimatedElapsedHours: number;
  notes?: string;
}

/**
 * Standard seed subjects
 */
export const SEED_SUBJECTS: SubjectMetadata[] = [
  {
    id: "subj-linear-algebra",
    name: "Linear Algebra",
    code: "LA",
    category: "gate_core",
    baseline: "prior_knowledge",
    notes: "Handwritten plan: 16 lectures · 35h recorded.",
  },
  {
    id: "subj-prob-stats",
    name: "Probability & Statistics",
    code: "P&S",
    category: "gate_core",
    baseline: "weak",
    notes: "Weak subject (incl. PNC). Whole course: 19 lectures, L1–L8 done, 11 left (26h 25m).",
  },
  {
    id: "subj-calculus",
    name: "Calculus",
    code: "CALC",
    category: "gate_core",
    baseline: "prior_knowledge",
    notes: "Low avg weightage (<5 marks). Using YT crash course (<=8h) instead of 35h full playlist.",
  },
  {
    id: "subj-python-dsa",
    name: "Python + DSA",
    code: "PY_DSA",
    category: "gate_core",
    baseline: "prior_knowledge",
    notes: "19 lectures · up to 35h recorded, before skipping familiar Python and repeat topics.",
  },
  {
    id: "subj-algorithms",
    name: "Algorithms",
    code: "ALGO",
    category: "gate_core",
    baseline: "neutral",
    notes: "Handwritten plan: 17 lectures · 35h recorded.",
  },
  {
    id: "subj-dwm",
    name: "Data Warehousing",
    code: "DWM",
    category: "gate_core",
    baseline: "prior_knowledge",
    notes: "Full course: 10h recorded.",
  },
  {
    id: "subj-dbms",
    name: "DBMS",
    code: "DBMS",
    category: "gate_core",
    baseline: "weak",
    notes: "Weak subject. 21 lectures / 75h total. L1 done (~4h est -> ~71h left; edit L1 actual runtime for exact balance).",
  },
  {
    id: "subj-aptitude",
    name: "General Aptitude",
    code: "GA",
    category: "gate_general",
    baseline: "neutral",
    notes: "Marathons only. Hard lock: Cannot be scheduled before 1 Dec 2026.",
  },
  {
    id: "subj-ml-ai",
    name: "Machine Learning & AI",
    code: "ML_AI",
    category: "gate_core",
    baseline: "prior_knowledge",
    notes: "Previous crash-course completed with some PYQs. Status: lectures_done, NOT mastered.",
  },
];

/**
 * Exact Dec 21–31, 2026 daily sprint plan from user's schedule.
 */
export const DEC_2026_SPRINT_PLAN: {
  date: string;
  label: string;
  pncTarget: string;
  dbmsTarget: string;
  isLighterDay?: boolean;
  note?: string;
}[] = [
  { date: "2026-12-21", label: "Dec 21", pncTarget: "L9–10 + L11 up to 2:02", dbmsTarget: "L2 (1)" },
  { date: "2026-12-22", label: "Dec 22", pncTarget: "Finish L11, L12–13 + L14 up to 0:50", dbmsTarget: "L3 (1)" },
  { date: "2026-12-23", label: "Dec 23", pncTarget: "Finish L14, L15–16 + L17 up to 0:51", dbmsTarget: "L4 (1)" },
  { date: "2026-12-24", label: "Dec 24", pncTarget: "Finish L17 + L18–19 ✓", dbmsTarget: "L5 (1)" },
  { date: "2026-12-25", label: "Dec 25 🎂", pncTarget: "Done", dbmsTarget: "L6–7 (2), lighter day", isLighterDay: true, note: "Birthday — lighter day" },
  { date: "2026-12-26", label: "Dec 26", pncTarget: "Done", dbmsTarget: "L8–10 (3)" },
  { date: "2026-12-27", label: "Dec 27", pncTarget: "Done", dbmsTarget: "L11–14 (4)" },
  { date: "2026-12-28", label: "Dec 28", pncTarget: "Done", dbmsTarget: "L15–17 (3)" },
  { date: "2026-12-29", label: "Dec 29", pncTarget: "Done", dbmsTarget: "L18–21 (4) ✓" },
  { date: "2026-12-30", label: "Dec 30", pncTarget: "—", dbmsTarget: "Overflow if needed; otherwise start DWM" },
  { date: "2026-12-31", label: "Dec 31", pncTarget: "—", dbmsTarget: "Finish DWM ✓" },
];

/**
 * Computes auto-recalculated daily pace needed to hit a course deadline.
 */
export function computeDeadlinePace(params: {
  today: string;
  deadlineDate?: string;
  remainingVideoMinutes: number;
  remainingLectures: number;
  playbackSpeed?: number;
  examDate?: string;
}): {
  daysLeft: number;
  videoMinutesPerDay: number;
  watchMinutesPerDay: number;
  lecturesPerDay: number;
  status: "ok" | "tight" | "overdue" | "past_exam" | "done" | "no_deadline";
} {
  const {
    today,
    deadlineDate,
    remainingVideoMinutes,
    remainingLectures,
    playbackSpeed = 1.5,
    examDate = "2027-02-06",
  } = params;

  if (remainingVideoMinutes <= 0 && remainingLectures <= 0) {
    return {
      daysLeft: 0,
      videoMinutesPerDay: 0,
      watchMinutesPerDay: 0,
      lecturesPerDay: 0,
      status: "done",
    };
  }
  if (!deadlineDate) {
    return {
      daysLeft: 0,
      videoMinutesPerDay: 0,
      watchMinutesPerDay: 0,
      lecturesPerDay: 0,
      status: "no_deadline",
    };
  }

  const todayMs = new Date(`${today}T00:00:00+05:30`).getTime();
  const dlMs = new Date(`${deadlineDate}T00:00:00+05:30`).getTime();
  const diffDays = Math.round((dlMs - todayMs) / 86400000);
  const inclusiveDays = diffDays + 1;

  if (diffDays < 0) {
    return {
      daysLeft: diffDays,
      videoMinutesPerDay: remainingVideoMinutes,
      watchMinutesPerDay: Math.round(remainingVideoMinutes / Math.max(1, playbackSpeed)),
      lecturesPerDay: remainingLectures,
      status: "overdue",
    };
  }

  const videoMinutesPerDay = Math.ceil(remainingVideoMinutes / Math.max(1, inclusiveDays));
  const watchMinutesPerDay = Math.ceil(videoMinutesPerDay / Math.max(1, playbackSpeed));
  const lecturesPerDay = Number((remainingLectures / Math.max(1, inclusiveDays)).toFixed(1));

  let status: "ok" | "tight" | "past_exam" = "ok";
  if (deadlineDate > examDate) {
    status = "past_exam";
  } else if (watchMinutesPerDay > 270) {
    status = "tight";
  }

  return {
    daysLeft: inclusiveDays,
    videoMinutesPerDay,
    watchMinutesPerDay,
    lecturesPerDay,
    status,
  };
}

/**
 * Reconciled Course List (fixed variants — no ESE, no DBMS 35h/92h, no Calculus 35h):
 *  - P&S (whole course incl. PNC): 19 lectures (L1–L8 done, L9–L19 = 26h 25m left), deadline 24 Dec 2026
 *  - DBMS: 21 lectures / 75h (L1 done ~4h est, L2–L21 = ~71h left), deadline 29 Dec 2026
 *  - DWM: 10h full course, deadline 31 Dec 2026
 *  - Linear Algebra: 16 lectures · 35h
 *  - Algorithms: 17 lectures · 35h
 *  - Python + DSA: 19 lectures · up to 35h
 *  - Calculus: YT Crash Course <=8h
 *  - General Aptitude: 15h marathons
 */
export const SEED_COURSE_VARIANTS: LectureCourseVariant[] = [
  {
    id: "course-p-stats",
    subjectId: "subj-prob-stats",
    label: "Probability & Statistics (incl. PNC)",
    isCrashCourse: false,
    totalLectures: 19,
    sourceRuntimeHours: 43, // Full 19L est; L9-L19 exact remaining is 26h 25m (1585m)
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: false,
    deadlineLocalDate: "2026-12-24",
    recordedHoursNote: "19 lectures total · L1–L8 done · 11 left (L9–L19) = 26h 25m · Target: 24 Dec",
    selected: true,
  },
  {
    id: "course-dbms-75h",
    subjectId: "subj-dbms",
    label: "DBMS Full Course (21L · 75h)",
    isCrashCourse: false,
    totalLectures: 21,
    sourceRuntimeHours: 75,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: true,
    deadlineLocalDate: "2026-12-29",
    recordedHoursNote: "~71h left if L1 was 4h (edit L1 actual runtime) · Target: 29 Dec",
    selected: true,
  },
  {
    id: "course-dwm",
    subjectId: "subj-dwm",
    label: "Data Warehousing (Full Course)",
    isCrashCourse: false,
    totalLectures: 8,
    sourceRuntimeHours: 10,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: false,
    deadlineLocalDate: "2026-12-31",
    recordedHoursNote: "Full course · 10h recorded · Target: 31 Dec",
    selected: true,
  },
  {
    id: "course-la",
    subjectId: "subj-linear-algebra",
    label: "Linear Algebra (16L · 35h)",
    isCrashCourse: false,
    totalLectures: 16,
    sourceRuntimeHours: 35,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: false,
    deadlineLocalDate: "2027-01-12",
    recordedHoursNote: "Handwritten plan: 16 lectures · 35h",
    selected: true,
  },
  {
    id: "course-algo",
    subjectId: "subj-algorithms",
    label: "Algorithms (17L · 35h)",
    isCrashCourse: false,
    totalLectures: 17,
    sourceRuntimeHours: 35,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: false,
    deadlineLocalDate: "2027-01-20",
    recordedHoursNote: "Handwritten plan: 17 lectures · 35h",
    selected: true,
  },
  {
    id: "course-py-dsa",
    subjectId: "subj-python-dsa",
    label: "Python + DSA (19L · Up to 35h)",
    isCrashCourse: false,
    totalLectures: 19,
    sourceRuntimeHours: 35,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: false,
    deadlineLocalDate: "2027-01-27",
    recordedHoursNote: "Up to 35h, before skipping familiar Python and repeat topics",
    selected: true,
  },
  {
    id: "course-calc-crash",
    subjectId: "subj-calculus",
    label: "Calculus YT Crash Course (≤8h)",
    isCrashCourse: true,
    totalLectures: 4,
    sourceRuntimeHours: 8,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: true,
    deadlineLocalDate: "2027-01-31",
    recordedHoursNote: "Low avg weightage (<5 marks) — compact YT crash course under 8h",
    selected: true,
  },
  {
    id: "course-aptitude",
    subjectId: "subj-aptitude",
    label: "General Aptitude Marathons",
    isCrashCourse: true,
    totalLectures: 5,
    sourceRuntimeHours: 15,
    effectiveMultiplier: 1.5,
    playbackSpeed: 1.5,
    isRuntimeEstimated: true,
    deadlineLocalDate: "2027-02-02",
    recordedHoursNote: "Marathons unlocked since 1 Dec 2026",
    selected: true,
  },
];

/**
 * Generates exact, editable lecture items for all V2 courses.
 * Exact screenshot guarantees:
 *  - P&S (course-p-stats): 19 lectures, L1–L8 done, L9–L19 sum to EXACTLY 1,585 minutes (26h 25m)
 *  - DBMS (course-dbms-75h): 21 lectures, L1 done (4h 00m editable est), L2–L21 sum to 4,260 min (71h 00m)
 *  - DWM (course-dwm): 8 lectures totaling 600 min (10h 00m)
 *  - LA (course-la): 16 lectures totaling 2,100 min (35h)
 *  - Algo (course-algo): 17 lectures totaling 2,100 min (35h)
 *  - Python+DSA (course-py-dsa): 19 lectures totaling 2,100 min (35h)
 *  - Calculus crash (course-calc-crash): 4 lectures totaling 480 min (8h)
 *  - Aptitude (course-aptitude): 5 marathons totaling 900 min (15h)
 */
export function createSeedLecturesV2(): LectureItem[] {
  const lectures: LectureItem[] = [];

  const pushEven = (
    courseVariantId: string,
    subjectId: string,
    totalCount: number,
    totalMinutes: number,
    titlePrefix: string,
    options?: {
      doneThrough?: number;
      isEstimated?: boolean;
      multiplier?: number;
      deadlineLocalDate?: string;
    }
  ) => {
    const doneThrough = options?.doneThrough ?? 0;
    const base = Math.floor(totalMinutes / totalCount);
    let remainder = totalMinutes - base * totalCount;
    for (let i = 1; i <= totalCount; i++) {
      const mins = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      lectures.push({
        id: `lec-${courseVariantId}-${i}`,
        courseVariantId,
        subjectId,
        ordinal: i,
        title: `${titlePrefix} L${i}`,
        runtimeMinutes: mins,
        runtimeSeconds: mins * 60,
        watchedSeconds: i <= doneThrough ? mins * 60 : 0,
        effectiveMultiplier: options?.multiplier ?? 1.5,
        skipStatus: "not_skipped",
        isCompleted: i <= doneThrough,
        isEstimated: options?.isEstimated ?? false,
        deadlineLocalDate: options?.deadlineLocalDate,
      });
    }
  };

  // 1. Probability & Statistics (incl. PNC): 19 lectures total
  // L1–L8 DONE (approx 16h 35m completed, editable), L9–L19 = EXACTLY 1,585 min (26h 25m)
  // L11 is seeded with 122m (2:02) so user's example works out-of-the-box; remaining 10 split the rest (1463m)
  const pStatsDoneDurations = [125, 125, 125, 125, 125, 125, 125, 120]; // 995m (~16h 35m)
  pStatsDoneDurations.forEach((mins, idx) => {
    const i = idx + 1;
    lectures.push({
      id: `lec-course-p-stats-${i}`,
      courseVariantId: "course-p-stats",
      subjectId: "subj-prob-stats",
      ordinal: i,
      title: `P&S / PNC L${i}`,
      runtimeMinutes: mins,
      runtimeSeconds: mins * 60,
      watchedSeconds: mins * 60,
      effectiveMultiplier: 1.5,
      skipStatus: "not_skipped",
      isCompleted: true,
      isEstimated: true,
      deadlineLocalDate: "2026-12-24",
    });
  });

  // L9–L19 exact total = 1585 minutes = 26h 25m
  const pStatsRemainingDurations = [146, 146, 122, 146, 146, 146, 146, 146, 147, 147, 147]; // sum = 1585m (26h 25m), L11 = 122m (2:02)
  pStatsRemainingDurations.forEach((mins, idx) => {
    const i = idx + 9;
    lectures.push({
      id: `lec-course-p-stats-${i}`,
      courseVariantId: "course-p-stats",
      subjectId: "subj-prob-stats",
      ordinal: i,
      title: `P&S / PNC L${i}`,
      runtimeMinutes: mins,
      runtimeSeconds: mins * 60,
      watchedSeconds: 0,
      effectiveMultiplier: 1.5,
      skipStatus: "not_skipped",
      isCompleted: false,
      isEstimated: i !== 11,
      deadlineLocalDate: "2026-12-24",
    });
  });

  // 2. DBMS: 21 lectures / 75h (4500m), L1 done (240m = 4h est), L2–L21 = 4260m (71h, 213m = 3h33m each)
  lectures.push({
    id: "lec-course-dbms-75h-1",
    courseVariantId: "course-dbms-75h",
    subjectId: "subj-dbms",
    ordinal: 1,
    title: "DBMS L1",
    runtimeMinutes: 240,
    runtimeSeconds: 240 * 60,
    watchedSeconds: 240 * 60,
    effectiveMultiplier: 1.5,
    skipStatus: "not_skipped",
    isCompleted: true,
    isEstimated: true,
    deadlineLocalDate: "2026-12-29",
    notes: "Default 4h estimate — edit to L1's actual runtime for exact remaining balance.",
  });
  for (let i = 2; i <= 21; i++) {
    lectures.push({
      id: `lec-course-dbms-75h-${i}`,
      courseVariantId: "course-dbms-75h",
      subjectId: "subj-dbms",
      ordinal: i,
      title: `DBMS L${i}`,
      runtimeMinutes: 213, // 3h 33m x 20 = 4260m = 71h 00m
      runtimeSeconds: 213 * 60,
      watchedSeconds: 0,
      effectiveMultiplier: 1.5,
      skipStatus: "not_skipped",
      isCompleted: false,
      isEstimated: true,
      deadlineLocalDate: "2026-12-29",
    });
  }

  // 3. Data Warehousing: 10h full course (8 editable lectures x 75m = 600m)
  pushEven("course-dwm", "subj-dwm", 8, 600, "DWM", {
    isEstimated: true,
    deadlineLocalDate: "2026-12-31",
  });

  // 4. Linear Algebra: 16 lectures · 35h (2100m)
  pushEven("course-la", "subj-linear-algebra", 16, 2100, "Linear Algebra", {
    isEstimated: true,
    deadlineLocalDate: "2027-01-12",
  });

  // 5. Algorithms: 17 lectures · 35h (2100m)
  pushEven("course-algo", "subj-algorithms", 17, 2100, "Algorithms", {
    isEstimated: true,
    deadlineLocalDate: "2027-01-20",
  });

  // 6. Python + DSA: 19 lectures · up to 35h (2100m)
  pushEven("course-py-dsa", "subj-python-dsa", 19, 2100, "Python + DSA", {
    isEstimated: true,
    deadlineLocalDate: "2027-01-27",
  });

  // 7. Calculus YT Crash Course: <=8h (4 sessions x 120m = 480m)
  pushEven("course-calc-crash", "subj-calculus", 4, 480, "Calculus Crash", {
    isEstimated: true,
    deadlineLocalDate: "2027-01-31",
  });

  // 8. General Aptitude Marathons: 5 sessions x 180m = 900m (15h)
  pushEven("course-aptitude", "subj-aptitude", 5, 900, "GA Marathon", {
    isEstimated: true,
    deadlineLocalDate: "2027-02-02",
  });

  return lectures;
}

/**
 * Rebalances remaining un-edited estimated lectures when total course hours or a known lecture (like DBMS L1) changes.
 * Never overwrites manually confirmed (isEstimated: false) or completed/skipped lectures.
 */
export function rebalanceCourseLectures(
  allLectures: LectureItem[],
  courseVariantId: string,
  totalCourseMinutes: number
): LectureItem[] {
  const courseLectures = allLectures.filter((l) => l.courseVariantId === courseVariantId);
  if (courseLectures.length === 0) return allLectures;

  let fixedMinutes = 0;
  const adjustable: LectureItem[] = [];

  for (const lec of courseLectures) {
    const mins =
      lec.runtimeSeconds != null
        ? Math.round(lec.runtimeSeconds / 60)
        : lec.runtimeMinutes ?? 0;

    if (lec.isCompleted || lec.skipStatus !== "not_skipped" || !lec.isEstimated) {
      fixedMinutes += mins;
    } else {
      adjustable.push(lec);
    }
  }

  if (adjustable.length === 0) return allLectures;

  const remainingToDistribute = Math.max(0, totalCourseMinutes - fixedMinutes);
  const base = Math.floor(remainingToDistribute / adjustable.length);
  let rem = remainingToDistribute - base * adjustable.length;

  const updatedById = new Map<string, LectureItem>();
  for (const lec of adjustable.sort((a, b) => a.ordinal - b.ordinal)) {
    const newMins = base + (rem > 0 ? 1 : 0);
    if (rem > 0) rem--;
    updatedById.set(lec.id, {
      ...lec,
      runtimeMinutes: newMins,
      runtimeSeconds: newMins * 60,
      watchedSeconds: Math.min(lec.watchedSeconds ?? 0, newMins * 60),
    });
  }

  return allLectures.map((l) => updatedById.get(l.id) ?? l);
}

/**
 * Calculates exact progress for a single course variant using its lectures (when present).
 */
export function computeCourseProgress(
  course: LectureCourseVariant,
  lectures: LectureItem[]
): {
  totalLectures: number;
  doneLectures: number;
  skippedLectures: number;
  remainingLectures: number;
  remainingVideoSeconds: number;
  remainingVideoMinutes: number;
  watchMinutesAtSpeed: number;
  effectiveStudyMinutes: number;
  playbackSpeed: number;
  hasEstimated: boolean;
  remainingRangeLabel: string;
} {
  const courseLectures = lectures
    .filter((l) => l.courseVariantId === course.id)
    .sort((a, b) => a.ordinal - b.ordinal);
  const speed = course.playbackSpeed && course.playbackSpeed > 0 ? course.playbackSpeed : 1.5;

  if (courseLectures.length === 0) {
    const totalSec = Math.round(course.sourceRuntimeHours * 3600);
    const remMin = Math.round(totalSec / 60);
    return {
      totalLectures: course.totalLectures ?? 0,
      doneLectures: 0,
      skippedLectures: 0,
      remainingLectures: course.totalLectures ?? 0,
      remainingVideoSeconds: totalSec,
      remainingVideoMinutes: remMin,
      watchMinutesAtSpeed: Math.round(remMin / speed),
      effectiveStudyMinutes: Math.round(remMin * course.effectiveMultiplier),
      playbackSpeed: speed,
      hasEstimated: Boolean(course.isRuntimeEstimated),
      remainingRangeLabel: course.totalLectures ? `Full course (${course.totalLectures}L)` : "Full course",
    };
  }

  let done = 0;
  let skipped = 0;
  let remSeconds = 0;
  let hasEstimated = Boolean(course.isRuntimeEstimated);
  const leftOrdinals: number[] = [];

  for (const lec of courseLectures) {
    if (lec.isCompleted) {
      done++;
      continue;
    }
    if (lec.skipStatus !== "not_skipped") {
      skipped++;
      continue;
    }
    const totalSec =
      lec.runtimeSeconds != null
        ? lec.runtimeSeconds
        : (lec.runtimeMinutes ?? 0) * 60;
    const watched = Math.min(totalSec, Math.max(0, lec.watchedSeconds ?? 0));
    remSeconds += Math.max(0, totalSec - watched);
    leftOrdinals.push(lec.ordinal);
    if (lec.isEstimated) hasEstimated = true;
  }

  const remMin = Math.round(remSeconds / 60);
  let rangeLabel = "Done";
  if (leftOrdinals.length > 0) {
    const first = leftOrdinals[0];
    const last = leftOrdinals[leftOrdinals.length - 1];
    const isContiguous = last - first + 1 === leftOrdinals.length;
    if (done === 0 && skipped === 0) {
      rangeLabel = `Full course (${leftOrdinals.length}L)`;
    } else if (isContiguous && leftOrdinals.length > 1) {
      rangeLabel = `${leftOrdinals.length} (L${first}–L${last})`;
    } else if (leftOrdinals.length === 1) {
      rangeLabel = `1 (L${first})`;
    } else {
      rangeLabel = `${leftOrdinals.length} left`;
    }
  }

  return {
    totalLectures: courseLectures.length,
    doneLectures: done,
    skippedLectures: skipped,
    remainingLectures: leftOrdinals.length,
    remainingVideoSeconds: remSeconds,
    remainingVideoMinutes: remMin,
    watchMinutesAtSpeed: Math.round(remMin / speed),
    effectiveStudyMinutes: Math.round(remMin * course.effectiveMultiplier),
    playbackSpeed: speed,
    hasEstimated,
    remainingRangeLabel: rangeLabel,
  };
}

/**
 * Formats duration in minutes to concise human string like "26h 25m" or "42m".
 */
export function formatMinutesHM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}

/**
 * Formats video timestamp seconds to "H:MM" (or "H:MM:SS" when seconds non-zero).
 */
export function formatTimestamp(totalSeconds: number, alwaysShowSeconds: boolean = false): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (alwaysShowSeconds || s > 0) {
    return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${h}:${m.toString().padStart(2, "0")}`;
}

/**
 * Parses flexible user timestamp input:
 *  - "1:20" -> 80 min (4800s)
 *  - "1:20:30" -> 4830s
 *  - "80" or "80m" -> 80 min (4800s)
 *  - "2h 2m" or "2h2m" -> 122 min (7320s)
 *  - "1.5h" -> 90 min (5400s)
 */
export function parseTimestampToSeconds(input: string): number | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;

  // H:MM:SS or H:MM
  if (/^\d{1,2}:\d{1,2}(:\d{1,2})?$/.test(trimmed)) {
    const parts = trimmed.split(":").map(Number);
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
    if (parts.length === 2) {
      const [h, m] = parts;
      if (m >= 60) return null;
      return h * 3600 + m * 60;
    }
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return null;
    return h * 3600 + m * 60 + s;
  }

  // "2h 2m" or "2h" or "42m"
  const hmMatch = trimmed.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?$/);
  if (hmMatch && (hmMatch[1] || hmMatch[2] || hmMatch[3])) {
    const h = hmMatch[1] ? parseFloat(hmMatch[1]) : 0;
    const m = hmMatch[2] ? parseInt(hmMatch[2], 10) : 0;
    const s = hmMatch[3] ? parseInt(hmMatch[3], 10) : 0;
    return Math.round(h * 3600 + m * 60 + s);
  }

  // Plain integer/decimal minutes
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.round(parseFloat(trimmed) * 60);
  }

  return null;
}

/**
 * Calculates effective elapsed study minutes for a given source runtime and multiplier.
 * Invariant: elapsedMinutes = runtimeMinutes * multiplier
 * Does NOT divide by playback speed.
 */
export function calculateEffectiveMinutes(runtimeMinutes: number, multiplier: number): number {
  if (runtimeMinutes < 0) {
    throw new Error(`Runtime minutes cannot be negative: ${runtimeMinutes}`);
  }
  if (multiplier < 1.0) {
    throw new Error(`Time multiplier cannot be less than 1.0x: ${multiplier}`);
  }
  return Math.round(runtimeMinutes * multiplier);
}

/**
 * Computes the total source runtime hours and effective elapsed hours across selected courses.
 * Validates that exactly one course variant is active per subject (guard against duplicate DBMS/Calculus scheduling).
 */
export function calculateSelectedWorkload(courses: LectureCourseVariant[]): {
  totalSourceHours: number;
  totalEffectiveHours: number;
  totalWatchHoursAtSpeed: number;
  activeCourseCount: number;
  warnings: string[];
} {
  const selected = courses.filter((c) => c.selected);
  const subjectIds = new Set<string>();
  const warnings: string[] = [];

  let totalSourceHours = 0;
  let totalEffectiveHours = 0;
  let totalWatchHoursAtSpeed = 0;

  for (const course of selected) {
    if (subjectIds.has(course.subjectId)) {
      warnings.push(
        `DUPLICATE COURSE SELECTION: Multiple active courses selected for subject "${course.subjectId}". Exactly one variant must be selected.`
      );
    }
    subjectIds.add(course.subjectId);

    const speed = course.playbackSpeed && course.playbackSpeed > 0 ? course.playbackSpeed : 1.5;
    totalSourceHours += course.sourceRuntimeHours;
    totalEffectiveHours += course.sourceRuntimeHours * course.effectiveMultiplier;
    totalWatchHoursAtSpeed += course.sourceRuntimeHours / speed;
  }

  return {
    totalSourceHours: Number(totalSourceHours.toFixed(1)),
    totalEffectiveHours: Number(totalEffectiveHours.toFixed(1)),
    totalWatchHoursAtSpeed: Number(totalWatchHoursAtSpeed.toFixed(1)),
    activeCourseCount: selected.length,
    warnings,
  };
}
