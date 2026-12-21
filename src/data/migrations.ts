/**
 * StudyOS Non-Destructive Schema Migration (V1 -> V2 -> V3)
 * V3 updates:
 *   - Removes completed ESE exam subjects & tasks (exam finished in Nov 2026)
 *   - Removes unused course variants: DBMS 35h/92h and Calculus 35h
 *   - Applies fixed Dec 2026 deadlines:
 *       * P&S / PNC: 2026-12-24 (L9-10 + L11 up to 2:02 on Dec 21)
 *       * DBMS (21L / 75h): 2026-12-29 (L2 on Dec 21)
 *       * DWM (10h): 2026-12-31
 *   - NEVER resets existing GATE lecture completions, timestamps, mocks (incl. 21/100),
 *     sessions, PYQ attempts, errors, attendance, or day overrides.
 */

import { LectureCourseVariant, LectureItem, StudyTask } from "../domain/types";
import {
  DEFAULT_TIME_BLOCKS,
  SEED_COURSE_VARIANTS,
  SEED_SUBJECTS,
  createSeedLecturesV2,
} from "../domain/workload";
import type { UserDatabaseStore } from "./storage";

export const CURRENT_SCHEMA_VERSION = 3;

const REMOVED_COURSE_IDS = new Set([
  "course-dbms-crash",
  "course-dbms-full",
  "course-calc",
]);

export function migrateUserStoreToV2(store: UserDatabaseStore): boolean {
  let changed = false;

  // 1. Ensure profile defaults (SmartSight 9:30-11:00 p.m., Night Recall 11-12)
  if (!store.profile.settings) {
    store.profile.settings = {};
    changed = true;
  }
  if (!store.profile.settings.timeBlocks) {
    store.profile.settings.timeBlocks = { ...DEFAULT_TIME_BLOCKS };
    changed = true;
  }

  // 2. Already at V3? Just ensure missing arrays exist.
  if ((store.schemaVersion ?? 1) >= CURRENT_SCHEMA_VERSION) {
    if (!Array.isArray(store.lectures)) {
      store.lectures = [];
      changed = true;
    }
    if (!Array.isArray(store.migrationLog)) {
      store.migrationLog = [];
      changed = true;
    }
    return changed;
  }

  // 3. Reconcile subjects & remove completed ESE subjects
  const beforeSubjectsLen = (store.subjects || []).length;
  store.subjects = (store.subjects || []).filter(
    (s) => s.category !== "ese_only" && !s.id.startsWith("subj-ese")
  );
  if (store.subjects.length !== beforeSubjectsLen) changed = true;

  const existingSubjectIds = new Set(store.subjects.map((s) => s.id));
  for (const seedSubj of SEED_SUBJECTS) {
    if (!existingSubjectIds.has(seedSubj.id)) {
      store.subjects.push({ ...seedSubj });
      changed = true;
    } else {
      const idx = store.subjects.findIndex((s) => s.id === seedSubj.id);
      if (idx !== -1) {
        store.subjects[idx] = {
          ...store.subjects[idx],
          name: seedSubj.name,
          notes: seedSubj.notes,
        };
      }
    }
  }

  // 4. Reconcile courses: remove DBMS 35h/92h & Calculus 35h, keep user's fixed deadlines updated
  const oldCoursesById = new Map<string, LectureCourseVariant>();
  for (const c of store.courses || []) {
    if (!REMOVED_COURSE_IDS.has(c.id)) {
      oldCoursesById.set(c.id, c);
    }
  }

  const nextCourses: LectureCourseVariant[] = SEED_COURSE_VARIANTS.map((seed) => {
    const prev = oldCoursesById.get(seed.id);
    if (!prev) return { ...seed };
    // Apply new V3 screenshot deadlines for P&S, DBMS, DWM when migrating from <V3
    const forceNewDeadline =
      seed.id === "course-p-stats" ||
      seed.id === "course-dbms-75h" ||
      seed.id === "course-dwm";
    return {
      ...seed,
      selected: true,
      deadlineLocalDate: forceNewDeadline
        ? seed.deadlineLocalDate
        : prev.deadlineLocalDate ?? seed.deadlineLocalDate,
      playbackSpeed: prev.playbackSpeed ?? seed.playbackSpeed ?? 1.5,
      notes: prev.notes ?? seed.notes,
    };
  });

  // Preserve any custom user-created courses not in SEED_COURSE_VARIANTS or REMOVED_COURSE_IDS
  const seedCourseIds = new Set(SEED_COURSE_VARIANTS.map((c) => c.id));
  for (const c of store.courses || []) {
    if (!seedCourseIds.has(c.id) && !REMOVED_COURSE_IDS.has(c.id)) {
      nextCourses.push(c);
    }
  }
  store.courses = nextCourses;
  changed = true;

  // 5. Merge lecture items non-destructively (removing only deleted variants)
  const seedLectures = createSeedLecturesV2();
  const keptExistingLectures = (store.lectures || []).filter(
    (l) => !REMOVED_COURSE_IDS.has(l.courseVariantId) && !l.subjectId.startsWith("subj-ese")
  );
  const existingLecturesById = new Map<string, LectureItem>();
  for (const lec of keptExistingLectures) {
    existingLecturesById.set(lec.id, lec);
  }

  const mergedLectures: LectureItem[] = [...keptExistingLectures];
  for (const seedLec of seedLectures) {
    const existing = existingLecturesById.get(seedLec.id);
    if (!existing) {
      mergedLectures.push(seedLec);
    } else {
      if (seedLec.isCompleted && !existing.isCompleted) {
        existing.isCompleted = true;
        existing.watchedSeconds = Math.max(
          existing.watchedSeconds ?? 0,
          existing.runtimeSeconds ?? (existing.runtimeMinutes ?? 0) * 60
        );
      }
      if (existing.runtimeSeconds == null && existing.runtimeMinutes != null) {
        existing.runtimeSeconds = existing.runtimeMinutes * 60;
      }
      if (
        seedLec.courseVariantId === "course-p-stats" ||
        seedLec.courseVariantId === "course-dbms-75h" ||
        seedLec.courseVariantId === "course-dwm"
      ) {
        existing.deadlineLocalDate = seedLec.deadlineLocalDate;
      }
    }
  }
  store.lectures = mergedLectures;

  // 6. Remove completed ESE tasks & legacy giant blobs; preserve all real GATE progress
  const removedTaskIds = new Set<string>();
  store.tasks = (store.tasks || []).filter((t) => {
    const isEse = t.type === "ese" || t.subjectId.startsWith("subj-ese");
    if (isEse) {
      removedTaskIds.add(t.id);
      return false;
    }
    return true;
  });
  if (removedTaskIds.size > 0) {
    store.assignments = (store.assignments || []).filter((a) => !removedTaskIds.has(a.taskId));
  }

  // Cancel superseded coarse V1 aggregate blobs so they never double-count
  const legacyBlobIds = new Set([
    "task-la-core",
    "task-prob-core",
    "task-calc-core",
    "task-py-core",
    "task-algo-core",
    "task-dwm-core",
    "task-dbms-core",
    "task-aptitude-core",
  ]);
  const now = new Date().toISOString();
  for (const t of store.tasks) {
    if (legacyBlobIds.has(t.id) && t.status !== "done") {
      t.status = "canceled";
      t.why = "Superseded by V3 lecture-level schedule (progress preserved).";
      t.updatedAt = now;
    }
  }

  // Seed clean starter tasks for Dec 21 matching user's screenshot if no lecture tasks exist yet
  const todayDefault = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());

  const ensureTask = (task: StudyTask) => {
    if (!store.tasks.some((t) => t.id === task.id)) {
      store.tasks.push(task);
    }
  };

  const pStatsL9 = store.lectures.find((l) => l.id === "lec-course-p-stats-9");
  const pStatsL10 = store.lectures.find((l) => l.id === "lec-course-p-stats-10");
  const pStatsL11 = store.lectures.find((l) => l.id === "lec-course-p-stats-11");
  const dbmsL2 = store.lectures.find((l) => l.id === "lec-course-dbms-75h-2");

  // Update existing L9 label/due date if present
  const existingL9Task = store.tasks.find((t) => t.id === "task-lec-pstats-9");
  if (existingL9Task && existingL9Task.status !== "done") {
    existingL9Task.dueLocalDate = todayDefault;
    existingL9Task.why = "Dec 21 target: P&S / PNC L9–10 + L11 up to 2:02 (Deadline: 24 Dec)";
  } else if (pStatsL9 && !pStatsL9.isCompleted) {
    const mins = pStatsL9.runtimeMinutes ?? 146;
    ensureTask({
      id: "task-lec-pstats-9",
      userId: store.profile.id,
      type: "video",
      subjectId: "subj-prob-stats",
      lectureId: pStatsL9.id,
      title: "P&S / PNC L9",
      estimatedMinutes: mins,
      completedMinutes: 0,
      videoTotalSeconds: mins * 60,
      videoStoppedAtSeconds: pStatsL9.watchedSeconds ?? 0,
      timeBucket: "morning",
      sourceRef: { kind: "lecture", id: pStatsL9.id },
      dueLocalDate: todayDefault,
      status: "todo",
      pinned: false,
      priority: 1,
      why: "Dec 21 target: L9–10 + L11 up to 2:02 (Deadline: 24 Dec)",
      prerequisites: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  if (pStatsL10 && !pStatsL10.isCompleted) {
    const mins = pStatsL10.runtimeMinutes ?? 146;
    ensureTask({
      id: "task-lec-pstats-10",
      userId: store.profile.id,
      type: "video",
      subjectId: "subj-prob-stats",
      lectureId: pStatsL10.id,
      title: "P&S / PNC L10",
      estimatedMinutes: mins,
      completedMinutes: 0,
      videoTotalSeconds: mins * 60,
      videoStoppedAtSeconds: pStatsL10.watchedSeconds ?? 0,
      timeBucket: "morning",
      sourceRef: { kind: "lecture", id: pStatsL10.id },
      dueLocalDate: todayDefault,
      status: "todo",
      pinned: false,
      priority: 1,
      why: "Dec 21 target: L9–10 + L11 up to 2:02 (Deadline: 24 Dec)",
      prerequisites: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  if (pStatsL11 && !pStatsL11.isCompleted) {
    const mins = pStatsL11.runtimeMinutes ?? 122;
    ensureTask({
      id: "task-lec-pstats-11",
      userId: store.profile.id,
      type: "video",
      subjectId: "subj-prob-stats",
      lectureId: pStatsL11.id,
      title: "P&S / PNC L11 (up to 2:02)",
      estimatedMinutes: mins,
      completedMinutes: 0,
      videoTotalSeconds: mins * 60,
      videoStoppedAtSeconds: pStatsL11.watchedSeconds ?? 0,
      timeBucket: "afternoon_2_6",
      sourceRef: { kind: "lecture", id: pStatsL11.id },
      dueLocalDate: todayDefault,
      status: "todo",
      pinned: false,
      priority: 1,
      why: "Dec 21 target: watch up to 2:02, carry over any remaining video minutes (Deadline: 24 Dec)",
      prerequisites: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  const existingDbmsL2 = store.tasks.find((t) => t.id === "task-lec-dbms-2");
  if (existingDbmsL2 && existingDbmsL2.status !== "done") {
    existingDbmsL2.dueLocalDate = todayDefault;
    existingDbmsL2.why = "Dec 21 target: DBMS L2 (Deadline: 29 Dec)";
  } else if (dbmsL2 && !dbmsL2.isCompleted) {
    const mins = dbmsL2.runtimeMinutes ?? 213;
    ensureTask({
      id: "task-lec-dbms-2",
      userId: store.profile.id,
      type: "video",
      subjectId: "subj-dbms",
      lectureId: dbmsL2.id,
      title: "DBMS L2 (~est)",
      estimatedMinutes: mins,
      completedMinutes: 0,
      videoTotalSeconds: mins * 60,
      videoStoppedAtSeconds: dbmsL2.watchedSeconds ?? 0,
      timeBucket: "afternoon_2_6",
      sourceRef: { kind: "lecture", id: dbmsL2.id },
      dueLocalDate: todayDefault,
      status: "todo",
      pinned: false,
      priority: 1,
      why: "Dec 21 target: DBMS L2 (Deadline: 29 Dec)",
      prerequisites: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  ensureTask({
    id: "task-night-recall-gate",
    userId: store.profile.id,
    type: "revision",
    subjectId: "subj-prob-stats",
    title: "Night Recall: Active formula & error review",
    estimatedMinutes: 60,
    completedMinutes: 0,
    timeBucket: "night_recall",
    dueLocalDate: todayDefault,
    status: "todo",
    pinned: false,
    priority: 2,
    why: "Daily 11:00 p.m.–12:00 a.m. GATE DA revision block (after SmartSight)",
    prerequisites: [],
    createdAt: now,
    updatedAt: now,
  });

  // 7. Record migration audit entry
  if (!Array.isArray(store.migrationLog)) {
    store.migrationLog = [];
  }
  store.migrationLog.push({
    version: CURRENT_SCHEMA_VERSION,
    appliedAt: now,
    summary:
      "Migrated to V3: removed ESE section, removed DBMS 35h/92h & Calculus 35h variants, applied fixed deadlines (P&S 24 Dec, DBMS 29 Dec, DWM 31 Dec) and Dec 21 sprint targets.",
  });

  store.schemaVersion = CURRENT_SCHEMA_VERSION;
  return true;
}
