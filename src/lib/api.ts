/**
 * StudyOS Frontend API Client
 * Typed communication with Next.js App Router API endpoints.
 */

import {
  AttendanceDayRecord,
  DailyTimeBlockConfig,
  ErrorCategoryRecord,
  LectureCourseVariant,
  LectureItem,
  MockTestRecord,
  PlanPreview,
  QuestionAttempt,
  ReadinessSummary,
  StudyTask,
  SubjectMetadata,
  TimeBucket,
} from "@/domain/types";

export interface AppStateData {
  today: string;
  profile: any;
  subjects: SubjectMetadata[];
  timeBlocks: DailyTimeBlockConfig;
  tasks: StudyTask[];
  courses: LectureCourseVariant[];
  lectures: LectureItem[];
  assignments: any[];
  activeSession: any;
  mocks: MockTestRecord[];
  errors: ErrorCategoryRecord[];
  attendance: AttendanceDayRecord[];
  dayOverrides: any[];
  dayCapacities: any[];
  feasibility: any;
  readiness: ReadinessSummary;
  planVersions: any[];
  questions?: any[];
  attempts?: QuestionAttempt[];
}

export async function fetchAppState(): Promise<AppStateData> {
  const res = await fetch("/api/state", { cache: "no-store" });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to load state");
  return json.data;
}

export async function previewSchedulePlan(): Promise<PlanPreview> {
  const res = await fetch("/api/scheduler", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "preview" }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to preview plan");
  return json.data;
}

export async function commitSchedulePlan(planPreview: PlanPreview): Promise<void> {
  const res = await fetch("/api/scheduler", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "commit", planPreview }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to commit plan");
}

export async function rollbackSchedulePlan(targetVersion: number): Promise<void> {
  const res = await fetch("/api/scheduler", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "rollback", targetVersion }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to rollback plan");
}

export async function createTask(task: Partial<StudyTask>): Promise<StudyTask> {
  const res = await fetch("/api/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(task),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to create task");
  return json.data;
}

export async function updateTask(id: string, updates: Partial<StudyTask>): Promise<StudyTask> {
  const res = await fetch("/api/tasks", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...updates }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to update task");
  return json.data;
}

export async function deleteTask(id: string): Promise<void> {
  const res = await fetch(`/api/tasks?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to delete task");
}

export async function controlSession(
  action: "start" | "pause" | "resume" | "end",
  options?: { taskId?: string; actualSeconds?: number }
): Promise<any> {
  const res = await fetch("/api/sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...options }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Session control failed");
  return json.data;
}

export async function recordMockTest(mock: Partial<MockTestRecord>): Promise<MockTestRecord> {
  const res = await fetch("/api/mocks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(mock),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to record mock");
  return json.data;
}

export async function recordErrorItem(error: Partial<ErrorCategoryRecord>): Promise<ErrorCategoryRecord> {
  const res = await fetch("/api/errors", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(error),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to record error item");
  return json.data;
}

export async function reviewErrorItem(id: string, isSuccess: boolean): Promise<ErrorCategoryRecord> {
  const res = await fetch("/api/errors", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, isSuccess }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to review error item");
  return json.data;
}

export async function updateAttendance(
  date: string,
  options: { plannedAttendance?: boolean; actualAttendance?: boolean | null; userConfirmed?: boolean }
): Promise<void> {
  const res = await fetch("/api/attendance", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ date, ...options }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to update attendance");
}

export async function setDayCapacityOverride(
  localDate: string,
  minutes: number,
  reason: string
): Promise<void> {
  const res = await fetch("/api/overrides", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ localDate, minutes, reason }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to set day override");
}

export async function askGeminiAssistant(prompt: string, model?: string): Promise<any> {
  const res = await fetch("/api/gemini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, model }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to contact Gemini");
  return json.data;
}

// --- V2 Course, Lecture, Timestamp, Attempt & TimeBlock APIs ---

export async function selectCourseVariant(courseId: string): Promise<LectureCourseVariant[]> {
  const res = await fetch("/api/courses", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "select", courseId }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to switch course variant");
  return json.data;
}

export async function updateCourse(
  courseId: string,
  updates: Partial<LectureCourseVariant> & { rebalanceLectures?: boolean }
): Promise<LectureCourseVariant> {
  const res = await fetch("/api/courses", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ courseId, ...updates }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to update course");
  return json.data;
}

export async function updateLecture(
  id: string,
  updates: Partial<LectureItem> & { rebalanceCourseRemaining?: boolean }
): Promise<{ lecture: LectureItem; courseLectures: LectureItem[] }> {
  const res = await fetch("/api/lectures", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...updates }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to update lecture");
  return json.data;
}

export async function createLecture(lecture: Omit<LectureItem, "id">): Promise<LectureItem> {
  const res = await fetch("/api/lectures", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(lecture),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to create lecture");
  return json.data;
}

export async function saveTaskTimestamp(
  id: string,
  stoppedAtSeconds: number,
  options?: { markComplete?: boolean; newTotalSeconds?: number }
): Promise<StudyTask> {
  const res = await fetch("/api/tasks", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id,
      action: "save_timestamp",
      stoppedAtSeconds,
      ...options,
    }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to save timestamp");
  return json.data;
}

export async function recordQuestionAttempt(
  attempt: Omit<QuestionAttempt, "id" | "userId"> & {
    createRevisionTask?: boolean;
    errorCategory?: ErrorCategoryRecord["errorCategory"];
  }
): Promise<{ data: QuestionAttempt; revision?: any }> {
  const res = await fetch("/api/attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(attempt),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to save attempt");
  return { data: json.data, revision: json.revision };
}

export async function createRevisionFromAttempt(
  attemptId: string,
  options?: {
    errorCategory?: ErrorCategoryRecord["errorCategory"];
    dueLocalDate?: string;
    timeBucket?: TimeBucket;
    estimatedMinutes?: number;
    correctionNotes?: string;
  }
): Promise<{ errorItem: ErrorCategoryRecord; revisionTask: StudyTask }> {
  const res = await fetch("/api/attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "to_revision", attemptId, ...options }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to create revision task");
  return json.data;
}

export async function deleteQuestionAttempt(id: string): Promise<void> {
  const res = await fetch(`/api/attempts?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to delete attempt");
}

export async function updateTimeBlocks(
  timeBlocks: Partial<DailyTimeBlockConfig>
): Promise<{ timeBlocks: DailyTimeBlockConfig }> {
  const res = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ timeBlocks }),
  });
  const json = await res.json();
  if (!json.success) throw new Error(json.error || "Failed to save time blocks");
  return json.data;
}
