/**
 * StudyOS Readiness & Marks-Predictive Analytics Engine
 * Pure domain logic separating:
 *   1. Lecture coverage (output — NOT mastery)
 *   2. PYQ accuracy (correct / attempted, independent vs embedded)
 *   3. Spaced revision due queue (Error Notebook)
 *   4. Mock net score (after negative marks, excluding historical 2026 baseline)
 */

import {
  ErrorCategoryRecord,
  LectureCourseVariant,
  LectureItem,
  MockTestRecord,
  QuestionAttempt,
  ReadinessSubjectRow,
  ReadinessSummary,
  SubjectMetadata,
} from "./types";
import { computeCourseProgress } from "./workload";

export interface ReadinessInputs {
  today: string; // YYYY-MM-DD
  subjects: SubjectMetadata[];
  courses: LectureCourseVariant[];
  lectures: LectureItem[];
  attempts: QuestionAttempt[];
  errors: ErrorCategoryRecord[];
  mocks: MockTestRecord[];
}

export function computeReadinessSummary(inputs: ReadinessInputs): ReadinessSummary {
  const { today, subjects, courses, lectures, attempts, errors, mocks } = inputs;
  const selectedCourses = courses.filter((c) => c.selected);

  let lecturesDone = 0;
  let lecturesTotal = 0;
  let lecturesSkipped = 0;
  let recordedMinutesLeft = 0;
  let watchMinutesAtSpeedLeft = 0;
  let hasEstimatedRuntime = false;

  const subjectMap = new Map<string, ReadinessSubjectRow>();
  for (const subj of subjects) {
    if (subj.category === "ese_only") continue;
    subjectMap.set(subj.id, {
      subjectId: subj.id,
      subjectName: subj.name,
      lecturesDone: 0,
      lecturesTotal: 0,
      lecturesSkipped: 0,
      recordedMinutesLeft: 0,
      isEstimated: false,
      pyqCorrect: 0,
      pyqAttempted: 0,
      pyqAccuracyPercent: null,
      reviewsDue: 0,
      openErrors: 0,
      isWeak: subj.baseline === "weak",
    });
  }

  for (const course of selectedCourses) {
    const progress = computeCourseProgress(course, lectures);
    lecturesDone += progress.doneLectures;
    lecturesTotal += progress.totalLectures;
    lecturesSkipped += progress.skippedLectures;
    recordedMinutesLeft += progress.remainingVideoMinutes;
    watchMinutesAtSpeedLeft += progress.watchMinutesAtSpeed;
    if (progress.hasEstimated) hasEstimatedRuntime = true;

    const row = subjectMap.get(course.subjectId);
    if (row) {
      row.lecturesDone += progress.doneLectures;
      row.lecturesTotal += progress.totalLectures;
      row.lecturesSkipped += progress.skippedLectures;
      row.recordedMinutesLeft += progress.remainingVideoMinutes;
      row.isEstimated = row.isEstimated || progress.hasEstimated;
    }
  }

  let pyqIndependentCorrect = 0;
  let pyqIndependentAttempted = 0;
  let pyqEmbeddedAttempted = 0;

  for (const attempt of attempts) {
    if (attempt.isEmbeddedInLecture) {
      pyqEmbeddedAttempted++;
      continue;
    }
    if (attempt.result !== "skipped") {
      pyqIndependentAttempted++;
      if (attempt.result === "correct") {
        pyqIndependentCorrect++;
      }
      const row = subjectMap.get(attempt.subjectId);
      if (row) {
        row.pyqAttempted++;
        if (attempt.result === "correct") row.pyqCorrect++;
      }
    }
  }

  let reviewsDueToday = 0;
  let reviewsOverdue = 0;
  let openErrorsCount = 0;

  for (const err of errors) {
    if (err.status === "mastered") continue;
    openErrorsCount++;
    const isDue = err.nextReviewDate <= today;
    const isOverdue = err.nextReviewDate < today;
    if (isDue) reviewsDueToday++;
    if (isOverdue) reviewsOverdue++;

    const row = subjectMap.get(err.subjectId);
    if (row) {
      row.openErrors++;
      if (isDue) row.reviewsDue++;
    }
  }

  for (const row of subjectMap.values()) {
    row.pyqAccuracyPercent =
      row.pyqAttempted > 0 ? Math.round((row.pyqCorrect / row.pyqAttempted) * 100) : null;
  }

  const historicalMock = mocks.find((m) => m.isHistoricalBaseline);
  const currentMocks = mocks
    .filter((m) => !m.isHistoricalBaseline)
    .sort((a, b) => a.testDate.localeCompare(b.testDate) || a.testNumber - b.testNumber);

  const mockLatestNetScore =
    currentMocks.length > 0 ? currentMocks[currentMocks.length - 1].rawScore : null;

  const last3 = currentMocks.slice(-3);
  const mockRollingLast3Net =
    last3.length > 0
      ? Number((last3.reduce((sum, m) => sum + m.rawScore, 0) / last3.length).toFixed(1))
      : null;

  return {
    lecturesDone,
    lecturesTotal,
    lecturesSkipped,
    recordedMinutesLeft,
    watchMinutesAtSpeedLeft,
    hasEstimatedRuntime,
    pyqIndependentCorrect,
    pyqIndependentAttempted,
    pyqIndependentAccuracyPercent:
      pyqIndependentAttempted > 0
        ? Math.round((pyqIndependentCorrect / pyqIndependentAttempted) * 100)
        : null,
    pyqEmbeddedAttempted,
    reviewsDueToday,
    reviewsOverdue,
    openErrorsCount,
    mockCountCurrent: currentMocks.length,
    mockLatestNetScore,
    mockRollingLast3Net,
    mockHistoricalBaseline: historicalMock ? historicalMock.rawScore : null,
    bySubject: Array.from(subjectMap.values()).sort((a, b) => {
      if (a.isWeak !== b.isWeak) return a.isWeak ? -1 : 1;
      return b.recordedMinutesLeft - a.recordedMinutesLeft;
    }),
  };
}
