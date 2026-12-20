/**
 * StudyOS Non-Destructive Schema Migration (V1 -> V2)
 * Guarantees:
 *   - NEVER resets completed lectures, study sessions, mocks (incl. 21/100 baseline),
 *     errors, PYQ attempts, attendance records, day overrides, or custom user tasks.
 *   - Reconciles courses to match verified screenshot & user confirmations:
 *       * P&S (whole course incl. PNC): 19L, L1–L8 done, L9–L19 = 26h 25m left
 *       * DBMS: 21L / 75h, L1 done (~4h est), L2–L21 = ~71h left
 *       * DWM: 10h full course
 *       * Linear Algebra: 16L · 35h
 *       * Algorithms: 17L · 35h
 *       * Python + DSA: 19L · up to 35h
 *       * Calculus: YT crash course (<=8h) default; 16L · 35h full preserved as alt
 *   - Idempotent: running twice produces the exact same store.
 */

import { LectureCourseVariant, LectureItem, StudyTask } from "../domain/types";
import {
  DEFAULT_TIME_BLOCKS,
  SEED_COURSE_VARIANTS,
  SEED_SUBJECTS,
  createSeedLecturesV2,
} from "../domain/workload";
import type { UserDatabaseStore } from "./storage";

export const CURRENT_SCHEMA_VERSION = 2;

export function migrateUserStoreToV2(store: UserDatabaseStore): boolean {
  let changed = false;

  // 1. Ensure schemaVersion & profile defaults (SmartSight 9:30-11:00 p.m., Night Recall 11-12)
  if (!store.profile.settings) {
    store.profile.settings = {};
    changed = true;
  }
  if (!store.profile.settings.timeBlocks) {
    store.profile.settings.timeBlocks = { ...DEFAULT_TIME_BLOCKS };
    changed = true;
  }

  // 2. Reconcile subjects metadata (preserve custom user subjects)
  const existingSubjectIds = new Set(store.subjects.map((s) => s.id));
  for (const seedSubj of SEED_SUBJECTS) {
    if (!existingSubjectIds.has(seedSubj.id)) {
      store.subjects.push({ ...seedSubj });
      changed = true;
    } else {
      const idx = store.subjects.findIndex((s) => s.id === seedSubj.id);
      if (idx !== -1 && (store.schemaVersion ?? 1) < CURRENT_SCHEMA_VERSION) {
        store.subjects[idx] = {
          ...store.subjects[idx],
          name: seedSubj.name,
          notes: seedSubj.notes,
        };
        changed = true;
      }
    }
  }

  // 3. Already at V2? Just ensure missing arrays exist and return.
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

  // 4. V1 -> V2 Courses reconciliation (preserve user selections ONLY if already migrated; for V1 apply verified screenshot updates)
  const oldCoursesById = new Map<string, LectureCourseVariant>();
  for (const c of store.courses || []) {
    oldCoursesById.set(c.id, c);
  }

  const nextCourses: LectureCourseVariant[] = SEED_COURSE_VARIANTS.map((seed) => {
    const prev = oldCoursesById.get(seed.id);
    if (!prev) return { ...seed };
    return {
      ...seed,
      deadlineLocalDate: prev.deadlineLocalDate ?? seed.deadlineLocalDate,
      playbackSpeed: prev.playbackSpeed ?? seed.playbackSpeed ?? 1.5,
      notes: prev.notes ?? seed.notes,
    };
  });

  // Preserve any custom user-created courses not in SEED_COURSE_VARIANTS
  const seedCourseIds = new Set(SEED_COURSE_VARIANTS.map((c) => c.id));
  for (const c of store.courses || []) {
    if (!seedCourseIds.has(c.id)) {
      nextCourses.push(c);
    }
  }
  store.courses = nextCourses;
  changed = true;

  // 5. Seed/merge lecture items WITHOUT overwriting any existing completed or manually edited lectures
  const seedLectures = createSeedLecturesV2();
  const existingLecturesById = new Map<string, LectureItem>();
  for (const lec of store.lectures || []) {
    existingLecturesById.set(lec.id, lec);
  }

  const mergedLectures: LectureItem[] = [...(store.lectures || [])];
  for (const seedLec of seedLectures) {
    const existing = existingLecturesById.get(seedLec.id);
    if (!existing) {
      mergedLectures.push(seedLec);
    } else {
      // Never lose completion or watched progress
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
    }
  }
  store.lectures = mergedLectures;

  // 6. Seed clean, actionable Today starter tasks ONLY if user doesn't already have lecture-linked tasks
  const hasLectureTasks = (store.tasks || []).some((t) => Boolean(t.lectureId));
  if (!hasLectureTasks) {
    const now = new Date().toISOString();
    const todayDefault = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
    }).format(new Date());

    const pStatsL9 = store.lectures.find((l) => l.id === "lec-course-p-stats-9");
    const dbmsL2 = store.lectures.find((l) => l.id === "lec-course-dbms-75h-2");

    const starterTasks: StudyTask[] = [];
    if (pStatsL9 && !pStatsL9.isCompleted) {
      const mins = pStatsL9.runtimeMinutes ?? 146;
      starterTasks.push({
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
        why: "Next uncompleted P&S / PNC lecture (L1–L8 done)",
        prerequisites: [],
        createdAt: now,
        updatedAt: now,
      });
    }
    if (dbmsL2 && !dbmsL2.isCompleted) {
      const mins = dbmsL2.runtimeMinutes ?? 213;
      starterTasks.push({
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
        why: "Next uncompleted DBMS lecture (L1 done; edit L1 runtime for exact balance)",
        prerequisites: [],
        createdAt: now,
        updatedAt: now,
      });
    }

    // Add a clean Night Recall task (11:00 p.m. - 12:00 a.m.)
    starterTasks.push({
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

    // Update legacy giant aggregate video tasks so they don't double-count against lecture-level workload
    // We mark them with concise notes & keep them in backlog/deferred without deleting history!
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
    for (const t of store.tasks || []) {
      if (legacyBlobIds.has(t.id) && t.status !== "done") {
        t.status = "canceled"; // Replaced by granular lecture tracking — preserved in audit trail
        t.why = `${t.why ? t.why + " · " : ""}Superseded by V2 lecture-level tracking (progress preserved).`;
        t.updatedAt = now;
      }
    }

    // Append starter tasks (avoiding duplicate IDs)
    const existingTaskIds = new Set((store.tasks || []).map((t) => t.id));
    for (const st of starterTasks) {
      if (!existingTaskIds.has(st.id)) {
        store.tasks.push(st);
      }
    }
  }

  // 7. Record migration audit entry
  if (!Array.isArray(store.migrationLog)) {
    store.migrationLog = [];
  }
  store.migrationLog.push({
    version: CURRENT_SCHEMA_VERSION,
    appliedAt: new Date().toISOString(),
    summary:
      "Migrated to V2: P&S (19L, L1–8 done, 26h25m left), DBMS (21L/75h, L1 done ~4h est), DWM (10h), LA/Algo/Py+DSA (35h each), Calculus YT crash (<=8h), SmartSight 9:30–11:00 p.m. block + Night Recall 11–12. All existing progress preserved.",
  });

  store.schemaVersion = CURRENT_SCHEMA_VERSION;
  return true;
}
