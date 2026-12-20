import { describe, it, expect, beforeEach, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { getRemainingTaskMinutes, replanRemainingOnly } from "../../src/domain/scheduler";
import { computeDayCapacity } from "../../src/domain/calendar";
import { computeReadinessSummary } from "../../src/domain/readiness";
import { DEFAULT_TIME_BLOCKS, SEED_COURSE_VARIANTS, SEED_SUBJECTS, createSeedLecturesV2 } from "../../src/domain/workload";
import { StudyTask } from "../../src/domain/types";
import { StudyOSRepository } from "../../src/data/storage";

const TEMP_STORE = path.join(os.tmpdir(), `studyos-v2-test-${Date.now()}.json`);

describe("V2 Non-Destructive Migration, Partial Lectures & Readiness", () => {
  beforeEach(() => {
    process.env.STUDYOS_STORE_FILE = TEMP_STORE;
  });

  afterAll(() => {
    delete process.env.STUDYOS_STORE_FILE;
    if (fs.existsSync(TEMP_STORE)) fs.unlinkSync(TEMP_STORE);
  });

  it("carries over EXACTLY 42 video minutes when PNC L11 is stopped at 1:20 against 2:02", () => {
    const task: StudyTask = {
      id: "task-pnc-11",
      userId: "u1",
      type: "video",
      subjectId: "subj-prob-stats",
      title: "P&S / PNC L11",
      estimatedMinutes: 122, // 2:02
      completedMinutes: 80, // 1:20
      videoTotalSeconds: 122 * 60,
      videoStoppedAtSeconds: 80 * 60,
      dueLocalDate: "2026-12-21",
      status: "doing",
      pinned: false,
      priority: 1,
      prerequisites: [],
      createdAt: "2026-12-21T00:00:00Z",
      updatedAt: "2026-12-21T00:00:00Z",
    };

    const rem = getRemainingTaskMinutes(task);
    expect(rem.remainingVideoMinutes).toBe(42);
    expect(rem.remainingStudyMinutes).toBe(42);

    const preview = replanRemainingOnly({
      tasks: [task],
      currentLocalDate: "2026-12-21",
      examDate: "2026-12-22",
      dayCapacities: [computeDayCapacity("2026-12-21"), computeDayCapacity("2026-12-22")],
    });

    const pncSlot = preview.assignments.find((a) => a.taskId === "task-pnc-11");
    expect(pncSlot?.plannedMinutes).toBe(42);
    expect(preview.diff?.carriedOver).toHaveLength(1);
    expect(preview.diff?.carriedOver[0].remainingVideoMinutes).toBe(42);
  });

  it("flags deadline slips honestly inside replan diff when capacity is insufficient", () => {
    const task: StudyTask = {
      id: "task-tight",
      userId: "u1",
      type: "video",
      subjectId: "subj-dbms",
      title: "DBMS Heavy Lecture",
      estimatedMinutes: 600,
      completedMinutes: 0,
      dueLocalDate: "2026-12-21",
      status: "todo",
      pinned: false,
      priority: 1,
      prerequisites: [],
      createdAt: "2026-12-21T00:00:00Z",
      updatedAt: "2026-12-21T00:00:00Z",
    };

    const preview = replanRemainingOnly({
      tasks: [task],
      currentLocalDate: "2026-12-21",
      examDate: "2026-12-25",
      dayCapacities: ["2026-12-21", "2026-12-22", "2026-12-23"].map((d) =>
        computeDayCapacity(d, { holidayFocusedMinutes: 240 })
      ),
    });

    expect(preview.diff?.deadlineSlips.length).toBeGreaterThan(0);
    expect(preview.diff?.deadlineSlips[0].taskId).toBe("task-tight");
  });

  it("preserves SmartSight 9:30–11:00 p.m. and Night Recall 11–12 defaults without double-booking", () => {
    expect(DEFAULT_TIME_BLOCKS.smartSightStart).toBe("21:30");
    expect(DEFAULT_TIME_BLOCKS.smartSightEnd).toBe("23:00");
    expect(DEFAULT_TIME_BLOCKS.smartSightMinutes).toBe(90);
    expect(DEFAULT_TIME_BLOCKS.nightRecallMinutes).toBe(60);
    expect(
      DEFAULT_TIME_BLOCKS.morningMinutes +
        DEFAULT_TIME_BLOCKS.afternoonMinutes +
        DEFAULT_TIME_BLOCKS.nightRecallMinutes
    ).toBe(450);
  });

  it("separates lecture completion, PYQ correct/attempted, review due, and mock net score", () => {
    const readiness = computeReadinessSummary({
      today: "2026-12-21",
      subjects: SEED_SUBJECTS,
      courses: SEED_COURSE_VARIANTS,
      lectures: createSeedLecturesV2(),
      attempts: [
        {
          id: "a1",
          userId: "u1",
          stableQuestionId: "q-1",
          subjectId: "subj-prob-stats",
          isEmbeddedInLecture: false,
          result: "correct",
          confidence: "high",
          timeTakenSeconds: 120,
          attemptedAt: "2026-12-21T00:00:00Z",
        },
        {
          id: "a2",
          userId: "u1",
          stableQuestionId: "q-2",
          subjectId: "subj-prob-stats",
          isEmbeddedInLecture: false,
          result: "incorrect",
          confidence: "medium",
          timeTakenSeconds: 180,
          attemptedAt: "2026-12-21T00:00:00Z",
        },
        {
          id: "a3",
          userId: "u1",
          stableQuestionId: "q-emb",
          subjectId: "subj-dbms",
          isEmbeddedInLecture: true,
          result: "correct",
          confidence: "high",
          timeTakenSeconds: 90,
          attemptedAt: "2026-12-21T00:00:00Z",
        },
      ],
      errors: [
        {
          id: "e1",
          userId: "u1",
          subjectId: "subj-prob-stats",
          source: "q-2",
          errorCategory: "conceptual",
          correctionNotes: "Conditional prob",
          revisitIntervalDays: 1,
          nextReviewDate: "2026-12-21",
          attemptCount: 1,
          status: "pending",
          createdAt: "2026-12-21T00:00:00Z",
        },
      ],
      mocks: [
        {
          id: "m0",
          userId: "u1",
          testNumber: 0,
          isHistoricalBaseline: true,
          testDate: "2026-02-07",
          paperSource: "GATE 2026",
          rawScore: 21,
          maxMarks: 100,
          correctCount: 12,
          incorrectCount: 15,
          skippedCount: 38,
          negativeMarks: 5,
          timeSpentMinutes: 180,
          analysisCompleted: true,
        },
      ],
    });

    expect(readiness.pyqIndependentCorrect).toBe(1);
    expect(readiness.pyqIndependentAttempted).toBe(2);
    expect(readiness.pyqIndependentAccuracyPercent).toBe(50);
    expect(readiness.pyqEmbeddedAttempted).toBe(1);
    expect(readiness.reviewsDueToday).toBe(1);
    expect(readiness.mockLatestNetScore).toBeNull(); // Historical 21 excluded!
    expect(readiness.mockHistoricalBaseline).toBe(21);
  });

  it("saves timestamp on repository task & converts wrong PYQ into a Night Recall revision task in 1 click", () => {
    const repo = new StudyOSRepository("v2-smoke-user");
    const created = repo.createTask({
      type: "video",
      subjectId: "subj-prob-stats",
      lectureId: "lec-course-p-stats-11",
      title: "P&S / PNC L11",
      estimatedMinutes: 122,
      completedMinutes: 0,
      videoTotalSeconds: 122 * 60,
      videoStoppedAtSeconds: 0,
      timeBucket: "morning",
      status: "todo",
      pinned: false,
      priority: 1,
      prerequisites: [],
    });

    const saved = repo.saveTaskTimestamp(created.id, 80 * 60);
    expect(saved.videoStoppedAtSeconds).toBe(80 * 60);
    expect(saved.completedMinutes).toBe(80);
    expect(saved.status).toBe("doing");

    // 1-click wrong question -> revision task
    const attempt = repo.recordAttempt({
      stableQuestionId: "GATE-DA-2024-Q14",
      subjectId: "subj-prob-stats",
      isEmbeddedInLecture: false,
      result: "incorrect",
      confidence: "low",
      timeTakenSeconds: 180,
      attemptedAt: "2026-12-21T00:00:00Z",
    });
    const rev = repo.createRevisionFromAttempt(attempt.id);
    expect(rev.errorItem.source).toBe("GATE-DA-2024-Q14");
    expect(rev.revisionTask.timeBucket).toBe("night_recall");
    expect(rev.revisionTask.type).toBe("revision");
  });
});
