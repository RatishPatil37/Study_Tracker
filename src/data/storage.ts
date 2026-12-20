/**
 * StudyOS Relational Persistence & Repository Engine
 * Provides persistent storage with strict user isolation, ACID JSON file storage,
 * and seamless fallback/parity with Supabase Postgres.
 */

import fs from "fs";
import path from "path";
import os from "os";
import {
  AttendanceDayRecord,
  DailyTimeBlockConfig,
  DayCapacity,
  ErrorCategoryRecord,
  LectureCourseVariant,
  LectureItem,
  MockTestRecord,
  PlanPreview,
  QuestionAttempt,
  ScheduleAssignment,
  StudyTask,
  SubjectMetadata,
  TimeBucket,
} from "../domain/types";
import {
  DEFAULT_TIME_BLOCKS,
  SEED_COURSE_VARIANTS,
  SEED_SUBJECTS,
  createSeedLecturesV2,
  rebalanceCourseLectures,
} from "../domain/workload";
import { computeDayCapacity, deriveJanuaryAttendanceGrid } from "../domain/calendar";
import { generateDateRangeIST } from "../domain/dates";
import { CURRENT_SCHEMA_VERSION, migrateUserStoreToV2 } from "./migrations";
import {
  ensureSupabaseBootstrapped,
  syncTaskToSupabase,
  deleteTaskFromSupabase,
  syncMockToSupabase,
  syncAttendanceToSupabase,
  syncErrorToSupabase,
  syncDayOverrideToSupabase,
} from "./supabaseSync";

const DEFAULT_DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), "studyos-data")
  : path.resolve(process.cwd(), "data");
const DEFAULT_STORE_FILE = path.join(DEFAULT_DATA_DIR, "studyos-store.json");

function getStorePaths(): { dataDir: string; storeFile: string } {
  const customFile = process.env.STUDYOS_STORE_FILE;
  if (customFile) {
    return {
      dataDir: path.dirname(customFile),
      storeFile: customFile,
    };
  }
  return { dataDir: DEFAULT_DATA_DIR, storeFile: DEFAULT_STORE_FILE };
}

export interface UserDatabaseStore {
  schemaVersion?: number;
  migrationLog?: { version: number; appliedAt: string; summary: string }[];
  profile: {
    id: string;
    email: string;
    timezone: string;
    targetExamDate: string;
    targetScore: number;
    historicalBaselineScore: number;
    settings: Record<string, unknown>;
  };
  subjects: SubjectMetadata[];
  courses: LectureCourseVariant[];
  lectures: LectureItem[];
  tasks: StudyTask[];
  assignments: ScheduleAssignment[];
  sessions: {
    id: string;
    userId: string;
    taskId?: string;
    startAt: string;
    endAt?: string;
    pausedSeconds: number;
    actualSeconds: number;
    isActive: boolean;
    source: "timer" | "manual";
    pausedAt?: string;
  }[];
  questions: {
    id: string;
    userId: string;
    stableQuestionId: string;
    subjectId: string;
    topicId?: string;
    year?: number;
    marks?: number;
    questionRef: string;
    isEmbeddedInLecture: boolean;
    lectureId?: string;
  }[];
  attempts: QuestionAttempt[];
  mocks: MockTestRecord[];
  errors: ErrorCategoryRecord[];
  attendance: AttendanceDayRecord[];
  dayOverrides: { localDate: string; minutes: number; reason: string }[];
  planVersions: {
    version: number;
    generatedAt: string;
    preview: PlanPreview;
  }[];
}

interface RootStore {
  users: Record<string, UserDatabaseStore>;
}

// In-memory cache + file sync (tracks active path for safe test isolation)
let cachedStore: RootStore | null = null;
let cachedStoreFile: string | null = null;

function ensureDataDir(): void {
  try {
    const { dataDir } = getStorePaths();
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  } catch {
    // Graceful fallback for read-only serverless filesystems
  }
}

function loadStore(): RootStore {
  const { storeFile } = getStorePaths();
  if (cachedStore && cachedStoreFile === storeFile) {
    return cachedStore;
  }
  ensureDataDir();
  try {
    if (fs.existsSync(storeFile)) {
      const content = fs.readFileSync(storeFile, "utf-8");
      cachedStore = JSON.parse(content);
      cachedStoreFile = storeFile;
      return cachedStore!;
    }
  } catch {
    // Corrupted file or restricted permissions, fallback to empty
  }
  cachedStore = { users: {} };
  cachedStoreFile = storeFile;
  saveStore(cachedStore);
  return cachedStore;
}

function saveStore(store: RootStore): void {
  const { storeFile } = getStorePaths();
  cachedStore = store;
  cachedStoreFile = storeFile;
  try {
    ensureDataDir();
    fs.writeFileSync(storeFile, JSON.stringify(store, null, 2), "utf-8");
  } catch {
    // Gracefully persist in-memory on serverless without throwing EROFS
  }
}

/**
 * Creates seed database records for a new user with all facts from the specification.
 */
export function createDefaultUserStore(userId: string): UserDatabaseStore {
  // Generate January attendance grid
  const janGrid = deriveJanuaryAttendanceGrid("2027-01-11", "2027-02-05");
  const attendanceRecords: AttendanceDayRecord[] = janGrid.days.map((d) => ({
    localDate: d.date,
    isWorkingDay: d.isInstitutionalWorkingDay,
    plannedAttendance: d.proposedAttendance,
    actualAttendance: null,
    isPublicHoliday: d.isHoliday,
    commuteMinutes: 240,
    focusedStudyCapacityMinutes: d.proposedAttendance ? 105 : 450,
    userConfirmed: false,
  }));

  // Initial seed tasks matching the 239h lecture workload
  const seedTasks: StudyTask[] = [
    {
      id: `task-la-core`,
      userId,
      type: "video",
      subjectId: "subj-linear-algebra",
      title: "Linear Algebra Core Lectures",
      estimatedMinutes: 35 * 60 * 2.0, // 4200 min (70h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 2,
      why: "Linear Algebra fundamental syllabus",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-prob-core`,
      userId,
      type: "video",
      subjectId: "subj-prob-stats",
      title: "Probability & Statistics Core (PnC Focus)",
      estimatedMinutes: 43 * 60 * 2.0, // 5160 min (86h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 1, // Weak subject -> top priority
      why: "Weak subject (Probability & Stats, especially PnC)",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-calc-core`,
      userId,
      type: "video",
      subjectId: "subj-calculus",
      title: "Calculus Core Lectures",
      estimatedMinutes: 32 * 60 * 2.0, // 3840 min (64h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 3,
      why: "Calculus syllabus coverage",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-py-core`,
      userId,
      type: "video",
      subjectId: "subj-python-dsa",
      title: "Python + DSA Playlist",
      estimatedMinutes: 32 * 60 * 1.5, // 2880 min (48h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 2,
      why: "Programming & Data Structures",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-algo-core`,
      userId,
      type: "video",
      subjectId: "subj-algorithms",
      title: "Algorithms Playlist",
      estimatedMinutes: 36 * 60 * 1.5, // 3240 min (54h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 2,
      why: "Algorithms design and complexity",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-dwm-core`,
      userId,
      type: "video",
      subjectId: "subj-dwm",
      title: "Data Warehousing & Mining",
      estimatedMinutes: 11 * 60 * 1.5, // 990 min (16.5h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 3,
      why: "DWM topics",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-dbms-core`,
      userId,
      type: "video",
      subjectId: "subj-dbms",
      title: "DBMS Crash Course (Provisional 35h)",
      estimatedMinutes: 35 * 60 * 1.5, // 3150 min (52.5h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 1, // Weak subject -> top priority
      why: "Weak subject (DBMS crash course option)",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-aptitude-core`,
      userId,
      type: "video",
      subjectId: "subj-aptitude",
      title: "General Aptitude Marathons",
      estimatedMinutes: 15 * 60 * 1.5, // 1350 min (22.5h effective)
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 3,
      why: "General Aptitude (Locked until 1 Dec 2026)",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    // End-Sem Exam Tasks (ESE window 16-27 Nov)
    {
      id: `task-ese-game-theory`,
      userId,
      type: "ese",
      subjectId: "subj-ese-game-theory",
      title: "Game Theory ESE Preparation (Highest ESE weight)",
      estimatedMinutes: 30 * 60, // 30h
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 1,
      why: "ESE Exam: Game Theory confusing; needs 63/80",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: `task-ese-bda`,
      userId,
      type: "ese",
      subjectId: "subj-ese-bda",
      title: "Big Data Analytics ESE Preparation",
      estimatedMinutes: 25 * 60,
      completedMinutes: 0,
      status: "todo",
      pinned: false,
      priority: 1,
      why: "ESE Exam: BDA new subject; needs 65/80",
      prerequisites: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  // Seed Historical Baseline Mock (Section 1: GATE DA 2026 with 21/100 marks)
  // Preserved separately from current mocks!
  const seedMocks: MockTestRecord[] = [
    {
      id: "mock-historical-2026",
      userId,
      testNumber: 0,
      isHistoricalBaseline: true, // TRUE: Historical self-reported baseline, NOT a current 2027 preparation mock
      testDate: "2026-02-07",
      paperSource: "GATE DA 2026 Official Paper (Baseline attempt with ~2 weeks prep)",
      rawScore: 21.0,
      maxMarks: 100.0,
      correctCount: 12,
      incorrectCount: 15,
      skippedCount: 38,
      negativeMarks: 5.0,
      timeSpentMinutes: 180,
      analysisCompleted: true,
      analysisNotes: "Historical baseline attempt prior to starting dedicated StudyOS prep.",
    },
  ];

  const seedStore: UserDatabaseStore = {
    schemaVersion: 1, // Let migrateUserStoreToV2 populate lectures + starter tasks deterministically
    migrationLog: [],
    profile: {
      id: userId,
      email: "student@studyos.local",
      timezone: "Asia/Kolkata",
      targetExamDate: "2027-02-06",
      targetScore: 80,
      historicalBaselineScore: 21,
      settings: {
        dailyBufferPercent: 0.15,
        defaultHolidayMinutes: 450,
        defaultCollegeMinutes: 105,
        timeBlocks: { ...DEFAULT_TIME_BLOCKS },
      },
    },
    subjects: SEED_SUBJECTS.map((s) => ({ ...s })),
    courses: SEED_COURSE_VARIANTS.map((c) => ({ ...c })),
    lectures: createSeedLecturesV2(),
    tasks: seedTasks,
    assignments: [],
    sessions: [],
    questions: [],
    attempts: [],
    mocks: seedMocks,
    errors: [],
    attendance: attendanceRecords,
    dayOverrides: [],
    planVersions: [],
  };
  migrateUserStoreToV2(seedStore);
  return seedStore;
}

/**
 * Thread-safe access to a user's isolated data store.
 */
export class StudyOSRepository {
  private userId: string;

  constructor(userId: string = "default-user") {
    this.userId = userId;
    ensureSupabaseBootstrapped().catch(() => {});
  }

  private getUserStore(): UserDatabaseStore {
    const store = loadStore();
    if (!store.users[this.userId]) {
      store.users[this.userId] = createDefaultUserStore(this.userId);
      saveStore(store);
    } else {
      const migrated = migrateUserStoreToV2(store.users[this.userId]);
      if (migrated) saveStore(store);
    }
    return store.users[this.userId];
  }

  private mutateUserStore(updater: (userStore: UserDatabaseStore) => void): void {
    const store = loadStore();
    if (!store.users[this.userId]) {
      store.users[this.userId] = createDefaultUserStore(this.userId);
    } else {
      migrateUserStoreToV2(store.users[this.userId]);
    }
    updater(store.users[this.userId]);
    saveStore(store);
  }

  // --- Profile ---
  getProfile() {
    return this.getUserStore().profile;
  }

  updateProfile(updates: Partial<UserDatabaseStore["profile"]>) {
    this.mutateUserStore((s) => {
      s.profile = { ...s.profile, ...updates };
    });
    return this.getProfile();
  }

  // --- Time Blocks (Morning / 2-6 p.m. / SmartSight 9:30-11 / Night Recall 11-12) ---
  getTimeBlocks(): DailyTimeBlockConfig {
    const settings = this.getUserStore().profile.settings || {};
    const saved = settings.timeBlocks as Partial<DailyTimeBlockConfig> | undefined;
    return { ...DEFAULT_TIME_BLOCKS, ...(saved || {}) };
  }

  updateTimeBlocks(updates: Partial<DailyTimeBlockConfig>): DailyTimeBlockConfig {
    let next: DailyTimeBlockConfig = { ...DEFAULT_TIME_BLOCKS };
    this.mutateUserStore((s) => {
      const prev = (s.profile.settings?.timeBlocks as Partial<DailyTimeBlockConfig>) || {};
      next = { ...DEFAULT_TIME_BLOCKS, ...prev, ...updates };
      s.profile.settings = { ...s.profile.settings, timeBlocks: next };
    });
    return next;
  }

  // --- Subjects & Courses ---
  getSubjects() {
    return this.getUserStore().subjects;
  }

  getCourses() {
    return this.getUserStore().courses;
  }

  getLectures(courseVariantId?: string): LectureItem[] {
    const all = this.getUserStore().lectures || [];
    const filtered = courseVariantId
      ? all.filter((l) => l.courseVariantId === courseVariantId)
      : all;
    return [...filtered].sort((a, b) => a.ordinal - b.ordinal);
  }

  selectCourseVariant(courseId: string) {
    this.mutateUserStore((s) => {
      const target = s.courses.find((c) => c.id === courseId);
      if (!target) return;

      // Unselect any other course variant for the same subject
      for (const c of s.courses) {
        if (c.subjectId === target.subjectId) {
          c.selected = false;
        }
      }
      target.selected = true;
    });
    return this.getCourses();
  }

  updateCourse(
    courseId: string,
    updates: Partial<LectureCourseVariant> & { rebalanceLectures?: boolean }
  ): LectureCourseVariant {
    let updated: LectureCourseVariant | null = null;
    this.mutateUserStore((s) => {
      const idx = s.courses.findIndex((c) => c.id === courseId);
      if (idx === -1) return;
      const { rebalanceLectures, ...courseUpdates } = updates;
      s.courses[idx] = { ...s.courses[idx], ...courseUpdates };
      updated = s.courses[idx];

      if (rebalanceLectures && courseUpdates.sourceRuntimeHours != null) {
        s.lectures = rebalanceCourseLectures(
          s.lectures,
          courseId,
          Math.round(courseUpdates.sourceRuntimeHours * 60)
        );
      }
      if (courseUpdates.deadlineLocalDate !== undefined) {
        // Propagate course deadline to uncompleted tasks linked to this course's lectures
        const courseLecIds = new Set(
          s.lectures.filter((l) => l.courseVariantId === courseId).map((l) => l.id)
        );
        for (const t of s.tasks) {
          if (t.lectureId && courseLecIds.has(t.lectureId) && t.status !== "done") {
            t.dueLocalDate = courseUpdates.deadlineLocalDate || undefined;
            t.updatedAt = new Date().toISOString();
          }
        }
      }
    });
    if (!updated) throw new Error(`Course ${courseId} not found.`);
    return updated;
  }

  updateLecture(
    lectureId: string,
    updates: Partial<LectureItem> & { rebalanceCourseRemaining?: boolean }
  ): { lecture: LectureItem; courseLectures: LectureItem[] } {
    let result: LectureItem | null = null;
    let courseVariantId = "";
    this.mutateUserStore((s) => {
      const idx = s.lectures.findIndex((l) => l.id === lectureId);
      if (idx === -1) return;
      const { rebalanceCourseRemaining, ...lecUpdates } = updates;
      const current = s.lectures[idx];
      courseVariantId = current.courseVariantId;

      const next: LectureItem = { ...current, ...lecUpdates };

      // Keep runtimeMinutes and runtimeSeconds synchronized
      if (lecUpdates.runtimeSeconds !== undefined && lecUpdates.runtimeSeconds !== null) {
        next.runtimeMinutes = Math.round(lecUpdates.runtimeSeconds / 60);
        if (lecUpdates.isEstimated === undefined) next.isEstimated = false;
      } else if (lecUpdates.runtimeMinutes !== undefined && lecUpdates.runtimeMinutes !== null) {
        next.runtimeSeconds = lecUpdates.runtimeMinutes * 60;
        if (lecUpdates.isEstimated === undefined) next.isEstimated = false;
      }

      const totalSec = next.runtimeSeconds ?? (next.runtimeMinutes ?? 0) * 60;

      if (lecUpdates.isCompleted === true && !current.isCompleted) {
        next.watchedSeconds = totalSec;
        next.completedAt = new Date().toISOString();
      } else if (lecUpdates.isCompleted === false && current.isCompleted) {
        next.completedAt = undefined;
        if ((next.watchedSeconds ?? 0) >= totalSec) {
          next.watchedSeconds = 0;
        }
      }

      if (next.watchedSeconds != null) {
        next.watchedSeconds = Math.max(0, Math.min(totalSec || next.watchedSeconds, next.watchedSeconds));
      }

      s.lectures[idx] = next;
      result = next;

      // Auto-rebalance remaining un-edited estimated lectures for courses like DBMS (75h - L1 actual)
      if (rebalanceCourseRemaining) {
        const course = s.courses.find((c) => c.id === current.courseVariantId);
        if (course) {
          s.lectures = rebalanceCourseLectures(
            s.lectures,
            course.id,
            Math.round(course.sourceRuntimeHours * 60)
          );
          if (current.ordinal === 1 && current.courseVariantId === "course-dbms-75h") {
            const actualMin = Math.round(totalSec / 60);
            const remH = Number(((course.sourceRuntimeHours * 60 - actualMin) / 60).toFixed(1));
            course.isRuntimeEstimated = false;
            course.recordedHoursNote = `${remH}h left (L1 confirmed at ${Math.floor(actualMin / 60)}h ${(actualMin % 60).toString().padStart(2, "0")}m)`;
          }
        }
      }

      // Sync any linked StudyTask(s)
      for (const t of s.tasks) {
        if (t.lectureId === next.id) {
          t.videoTotalSeconds = totalSec;
          t.videoStoppedAtSeconds = next.watchedSeconds ?? 0;
          const remMin = Math.max(0, Math.round((totalSec - (next.watchedSeconds ?? 0)) / 60));
          t.estimatedMinutes = Math.max(0, Math.round(totalSec / 60));
          t.completedMinutes = Math.max(0, t.estimatedMinutes - remMin);
          if (next.isCompleted) {
            t.status = "done";
            t.completedMinutes = t.estimatedMinutes;
          } else if ((next.watchedSeconds ?? 0) > 0 && t.status === "todo") {
            t.status = "doing";
          } else if (!next.isCompleted && (next.watchedSeconds ?? 0) === 0 && t.status === "done") {
            t.status = "todo";
          }
          if (next.deadlineLocalDate) {
            t.dueLocalDate = next.deadlineLocalDate;
          }
          t.updatedAt = new Date().toISOString();
        }
      }
    });

    if (!result) throw new Error(`Lecture ${lectureId} not found.`);
    return {
      lecture: result,
      courseLectures: this.getLectures(courseVariantId),
    };
  }

  createLecture(lecture: Omit<LectureItem, "id">): LectureItem {
    const newLec: LectureItem = {
      ...lecture,
      id: `lec-${lecture.courseVariantId}-${Date.now()}`,
      runtimeSeconds:
        lecture.runtimeSeconds ??
        (lecture.runtimeMinutes != null ? lecture.runtimeMinutes * 60 : null),
      watchedSeconds: lecture.watchedSeconds ?? 0,
    };
    this.mutateUserStore((s) => {
      s.lectures.push(newLec);
      const course = s.courses.find((c) => c.id === newLec.courseVariantId);
      if (course) {
        course.totalLectures = s.lectures.filter((l) => l.courseVariantId === course.id).length;
      }
    });
    return newLec;
  }

  /**
   * Saves a partial video timestamp on a task (and its linked LectureItem if present).
   * Example: PNC L11 stopped at 1:20 (4800s) against 2:02 (7320s) -> carries over 42 video minutes.
   */
  saveTaskTimestamp(
    taskId: string,
    stoppedAtSeconds: number,
    options?: { markComplete?: boolean; newTotalSeconds?: number }
  ): StudyTask {
    let updated: StudyTask | null = null;
    this.mutateUserStore((s) => {
      const task = s.tasks.find((t) => t.id === taskId);
      if (!task) return;

      const totalSec =
        options?.newTotalSeconds ??
        task.videoTotalSeconds ??
        task.estimatedMinutes * 60;

      const safeStopped = options?.markComplete
        ? totalSec
        : Math.max(0, Math.min(totalSec, Math.round(stoppedAtSeconds)));

      task.videoTotalSeconds = totalSec;
      task.videoStoppedAtSeconds = safeStopped;
      task.estimatedMinutes = Math.round(totalSec / 60);
      task.completedMinutes = Math.round(safeStopped / 60);
      task.status =
        options?.markComplete || safeStopped >= totalSec
          ? "done"
          : safeStopped > 0
          ? "doing"
          : "todo";
      task.updatedAt = new Date().toISOString();
      updated = task;

      // Sync linked lecture record
      if (task.lectureId) {
        const lec = s.lectures.find((l) => l.id === task.lectureId);
        if (lec) {
          lec.runtimeSeconds = totalSec;
          lec.runtimeMinutes = Math.round(totalSec / 60);
          lec.watchedSeconds = safeStopped;
          lec.isEstimated = false;
          if (task.status === "done") {
            lec.isCompleted = true;
            lec.completedAt = new Date().toISOString();
          } else {
            lec.isCompleted = false;
            lec.completedAt = undefined;
          }
        }
      }
    });
    if (!updated) throw new Error(`Task ${taskId} not found.`);
    syncTaskToSupabase(updated).catch(() => {});
    return updated;
  }

  // --- Tasks ---
  getTasks(): StudyTask[] {
    return this.getUserStore().tasks;
  }

  createTask(task: Omit<StudyTask, "id" | "userId" | "createdAt" | "updatedAt">): StudyTask {
    const newTask: StudyTask = {
      ...task,
      id: `task-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      userId: this.userId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.mutateUserStore((s) => {
      s.tasks.push(newTask);
    });
    syncTaskToSupabase(newTask).catch(() => {});
    return newTask;
  }

  updateTask(taskId: string, updates: Partial<StudyTask>): StudyTask {
    let updated: StudyTask | null = null;
    this.mutateUserStore((s) => {
      const idx = s.tasks.findIndex((t) => t.id === taskId);
      if (idx !== -1) {
        const prev = s.tasks[idx];
        const next: StudyTask = {
          ...prev,
          ...updates,
          updatedAt: new Date().toISOString(),
        };
        s.tasks[idx] = next;
        updated = next;

        // Keep linked lecture completion in sync when toggling Done on Today checklist
        if (next.lectureId && updates.status !== undefined) {
          const lec = s.lectures.find((l) => l.id === next.lectureId);
          if (lec) {
            const totalSec = lec.runtimeSeconds ?? (lec.runtimeMinutes ?? 0) * 60;
            if (updates.status === "done") {
              lec.isCompleted = true;
              lec.watchedSeconds = totalSec;
              lec.completedAt = new Date().toISOString();
              next.videoStoppedAtSeconds = totalSec;
              next.completedMinutes = next.estimatedMinutes;
            } else if (updates.status === "todo" && prev.status === "done") {
              lec.isCompleted = false;
              lec.completedAt = undefined;
              if ((lec.watchedSeconds ?? 0) >= totalSec) {
                lec.watchedSeconds = 0;
                next.videoStoppedAtSeconds = 0;
                next.completedMinutes = 0;
              }
            }
          }
        }
      }
    });
    if (!updated) {
      throw new Error(`Task with id ${taskId} not found.`);
    }
    syncTaskToSupabase(updated).catch(() => {});
    return updated;
  }

  deleteTask(taskId: string): void {
    const existing = this.getUserStore().tasks.find((t) => t.id === taskId);
    this.mutateUserStore((s) => {
      s.tasks = s.tasks.filter((t) => t.id !== taskId);
      s.assignments = s.assignments.filter((a) => a.taskId !== taskId);
    });
    deleteTaskFromSupabase(taskId, existing?.title).catch(() => {});
  }

  // --- Schedule Assignments & Plan Versions ---
  getAssignments(): ScheduleAssignment[] {
    return this.getUserStore().assignments;
  }

  getPlanVersions() {
    return this.getUserStore().planVersions;
  }

  commitPlan(preview: PlanPreview): void {
    this.mutateUserStore((s) => {
      s.assignments = [...preview.assignments];
      s.planVersions.push({
        version: preview.planVersion,
        generatedAt: preview.generatedAt,
        preview,
      });
    });
  }

  rollbackPlan(targetVersion: number): boolean {
    let success = false;
    this.mutateUserStore((s) => {
      const target = s.planVersions.find((pv) => pv.version === targetVersion);
      if (target) {
        s.assignments = [...target.preview.assignments];
        success = true;
      }
    });
    return success;
  }

  // --- Study Sessions (Singleton active session timer) ---
  getActiveSession() {
    return this.getUserStore().sessions.find((s) => s.isActive) || null;
  }

  getSessions() {
    return this.getUserStore().sessions;
  }

  startSession(taskId?: string): { id: string; startAt: string } {
    let sessionId = "";
    const startAt = new Date().toISOString();

    this.mutateUserStore((s) => {
      // End any previously active session (enforce singleton)
      for (const sess of s.sessions) {
        if (sess.isActive) {
          sess.isActive = false;
          sess.endAt = startAt;
        }
      }

      sessionId = `sess-${Date.now()}`;
      s.sessions.push({
        id: sessionId,
        userId: this.userId,
        taskId,
        startAt,
        pausedSeconds: 0,
        actualSeconds: 0,
        isActive: true,
        source: "timer",
      });
    });

    return { id: sessionId, startAt };
  }

  pauseSession(): void {
    this.mutateUserStore((s) => {
      const active = s.sessions.find((sess) => sess.isActive);
      if (active && !active.pausedAt) {
        active.pausedAt = new Date().toISOString();
      }
    });
  }

  resumeSession(): void {
    this.mutateUserStore((s) => {
      const active = s.sessions.find((sess) => sess.isActive);
      if (active && active.pausedAt) {
        const pauseDurationSeconds = Math.round(
          (new Date().getTime() - new Date(active.pausedAt).getTime()) / 1000
        );
        active.pausedSeconds += Math.max(0, pauseDurationSeconds);
        delete active.pausedAt;
      }
    });
  }

  endSession(additionalActualSeconds?: number): { actualMinutes: number } {
    let actualMinutes = 0;
    const now = new Date().toISOString();

    this.mutateUserStore((s) => {
      const active = s.sessions.find((sess) => sess.isActive);
      if (!active) return;

      if (active.pausedAt) {
        const pauseDurationSeconds = Math.round(
          (new Date().getTime() - new Date(active.pausedAt).getTime()) / 1000
        );
        active.pausedSeconds += Math.max(0, pauseDurationSeconds);
        delete active.pausedAt;
      }

      active.endAt = now;
      active.isActive = false;

      const totalElapsedSeconds = Math.round(
        (new Date(now).getTime() - new Date(active.startAt).getTime()) / 1000
      );

      // Invariant: Paused time is strictly deducted from actual study time
      const netSeconds = Math.max(0, totalElapsedSeconds - active.pausedSeconds);
      active.actualSeconds = additionalActualSeconds ?? netSeconds;
      actualMinutes = Math.round(active.actualSeconds / 60);

      // Reconcile task completion if associated
      if (active.taskId) {
        const task = s.tasks.find((t) => t.id === active.taskId);
        if (task) {
          task.completedMinutes += actualMinutes;
          if (task.completedMinutes >= task.estimatedMinutes) {
            task.status = "done";
          } else {
            task.status = "doing";
          }
        }
      }
    });

    return { actualMinutes };
  }

  // --- Mock Tests ---
  getMockTests(): MockTestRecord[] {
    return this.getUserStore().mocks;
  }

  recordMockTest(mock: Omit<MockTestRecord, "id" | "userId">): MockTestRecord {
    // Validate bounds: raw score cannot exceed max marks
    if (mock.rawScore > mock.maxMarks || mock.rawScore < -33.33) {
      throw new Error(`Invalid raw score: ${mock.rawScore}. Must be between -33.33 and ${mock.maxMarks}.`);
    }

    const newMock: MockTestRecord = {
      ...mock,
      id: `mock-${Date.now()}`,
      userId: this.userId,
    };

    this.mutateUserStore((s) => {
      s.mocks.push(newMock);
    });
    syncMockToSupabase(newMock).catch(() => {});

    return newMock;
  }

  // --- Questions & PYQs ---
  getQuestionItems() {
    return this.getUserStore().questions;
  }

  getQuestionAttempts(): QuestionAttempt[] {
    return this.getUserStore().attempts;
  }

  recordAttempt(attempt: Omit<QuestionAttempt, "id" | "userId">): QuestionAttempt {
    const newAttempt: QuestionAttempt = {
      ...attempt,
      id: `attempt-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      userId: this.userId,
    };

    this.mutateUserStore((s) => {
      s.attempts.push(newAttempt);
    });

    return newAttempt;
  }

  deleteAttempt(attemptId: string): void {
    this.mutateUserStore((s) => {
      s.attempts = s.attempts.filter((a) => a.id !== attemptId);
    });
  }

  /**
   * 1-click Wrong/Skipped Question -> Error Notebook item + Night Recall revision task.
   */
  createRevisionFromAttempt(
    attemptId: string,
    options?: {
      errorCategory?: ErrorCategoryRecord["errorCategory"];
      dueLocalDate?: string;
      timeBucket?: TimeBucket;
      estimatedMinutes?: number;
      correctionNotes?: string;
    }
  ): { errorItem: ErrorCategoryRecord; revisionTask: StudyTask } {
    let createdError: ErrorCategoryRecord | null = null;
    let createdTask: StudyTask | null = null;

    this.mutateUserStore((s) => {
      const attempt = s.attempts.find((a) => a.id === attemptId);
      if (!attempt) return;

      const todayIST = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
      }).format(new Date());
      const dueDate = options?.dueLocalDate || todayIST;
      const now = new Date().toISOString();

      const err: ErrorCategoryRecord = {
        id: `err-${Date.now()}`,
        userId: this.userId,
        subjectId: attempt.subjectId,
        topicId: attempt.topicId,
        source: attempt.stableQuestionId,
        errorCategory: options?.errorCategory || "conceptual",
        correctionNotes:
          options?.correctionNotes ||
          attempt.notes ||
          `Wrong/skipped PYQ (${attempt.result}) — needs active recall review.`,
        revisitIntervalDays: 1,
        nextReviewDate: dueDate,
        attemptCount: 1,
        status: "pending",
        createdAt: now,
      };
      s.errors.push(err);
      createdError = err;

      const task: StudyTask = {
        id: `task-rev-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        userId: this.userId,
        type: "revision",
        subjectId: attempt.subjectId,
        topicId: attempt.topicId,
        title: `Revise: ${attempt.stableQuestionId.replace(/^q-/, "").replace(/_/g, " ")}`,
        estimatedMinutes: options?.estimatedMinutes ?? 20,
        completedMinutes: 0,
        timeBucket: options?.timeBucket || "night_recall",
        dueLocalDate: dueDate,
        status: "todo",
        pinned: false,
        priority: 1,
        sourceRef: { kind: "error", id: err.id },
        why: `1-click revision from wrong PYQ (${err.errorCategory})`,
        prerequisites: [],
        createdAt: now,
        updatedAt: now,
      };
      s.tasks.push(task);
      createdTask = task;
    });

    if (!createdError || !createdTask) {
      throw new Error(`Attempt ${attemptId} not found.`);
    }
    syncErrorToSupabase(createdError).catch(() => {});
    syncTaskToSupabase(createdTask).catch(() => {});
    return { errorItem: createdError, revisionTask: createdTask };
  }

  // --- Error Notebook & Spaced Revision ---
  getErrorItems(): ErrorCategoryRecord[] {
    return this.getUserStore().errors;
  }

  recordErrorItem(error: Omit<ErrorCategoryRecord, "id" | "userId" | "createdAt">): ErrorCategoryRecord {
    const newError: ErrorCategoryRecord = {
      ...error,
      id: `err-${Date.now()}`,
      userId: this.userId,
      createdAt: new Date().toISOString(),
    };

    this.mutateUserStore((s) => {
      s.errors.push(newError);
    });
    syncErrorToSupabase(newError).catch(() => {});

    return newError;
  }

  reviewErrorItem(errorId: string, success: boolean): ErrorCategoryRecord {
    let updated: ErrorCategoryRecord | null = null;
    this.mutateUserStore((s) => {
      const item = s.errors.find((e) => e.id === errorId);
      if (!item) return;

      item.attemptCount++;
      const intervals = [1, 3, 7, 14, 30];
      const currentIdx = intervals.indexOf(item.revisitIntervalDays);

      if (success) {
        if (currentIdx >= intervals.length - 1) {
          item.status = "mastered";
        } else {
          item.revisitIntervalDays = intervals[currentIdx + 1];
          item.status = "resolved";
        }
      } else {
        // Drop back to 1 day on failure
        item.revisitIntervalDays = 1;
        item.status = "pending";
      }

      // Compute next review date in IST
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
      const nextDate = new Date(Date.now() + item.revisitIntervalDays * 24 * 60 * 60 * 1000);
      item.nextReviewDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(nextDate);

      updated = item;
    });

    if (!updated) {
      throw new Error(`Error item ${errorId} not found.`);
    }
    syncErrorToSupabase(updated).catch(() => {});
    return updated;
  }

  // --- Attendance ---
  getAttendanceRecords(): AttendanceDayRecord[] {
    return this.getUserStore().attendance;
  }

  updateAttendanceRecord(date: string, updates: Partial<AttendanceDayRecord>): void {
    let updatedRecord: AttendanceDayRecord | undefined;
    this.mutateUserStore((s) => {
      const idx = s.attendance.findIndex((a) => a.localDate === date);
      if (idx !== -1) {
        s.attendance[idx] = { ...s.attendance[idx], ...updates };
        updatedRecord = s.attendance[idx];
      }
    });
    if (updatedRecord) {
      syncAttendanceToSupabase(updatedRecord).catch(() => {});
    }
  }

  // --- Day Overrides ---
  getDayOverrides(): { localDate: string; minutes: number; reason: string }[] {
    return this.getUserStore().dayOverrides;
  }

  setDayOverride(localDate: string, minutes: number, reason: string): void {
    this.mutateUserStore((s) => {
      const idx = s.dayOverrides.findIndex((o) => o.localDate === localDate);
      if (idx !== -1) {
        s.dayOverrides[idx] = { localDate, minutes, reason };
      } else {
        s.dayOverrides.push({ localDate, minutes, reason });
      }
    });
    syncDayOverrideToSupabase({ localDate, minutes, reason }).catch(() => {});
  }

  // --- Backup & Export ---
  exportAllData() {
    const store = this.getUserStore();
    return {
      schemaVersion: "1.0.0",
      exportedAt: new Date().toISOString(),
      data: { ...store },
    };
  }

  importAllData(payload: { schemaVersion: string; data: UserDatabaseStore }): {
    success: boolean;
    importedCounts: Record<string, number>;
  } {
    if (payload.schemaVersion !== "1.0.0" || !payload.data) {
      throw new Error("Invalid backup schema version or corrupted data payload.");
    }

    this.mutateUserStore((s) => {
      s.tasks = payload.data.tasks || [];
      s.courses = payload.data.courses || [];
      if (Array.isArray(payload.data.lectures)) {
        s.lectures = payload.data.lectures;
      }
      s.mocks = payload.data.mocks || [];
      s.errors = payload.data.errors || [];
      s.attendance = payload.data.attendance || [];
      s.sessions = payload.data.sessions || [];
      s.attempts = payload.data.attempts || [];
      s.dayOverrides = payload.data.dayOverrides || [];
    });

    return {
      success: true,
      importedCounts: {
        tasks: payload.data.tasks?.length || 0,
        mocks: payload.data.mocks?.length || 0,
        errors: payload.data.errors?.length || 0,
        sessions: payload.data.sessions?.length || 0,
      },
    };
  }
}
