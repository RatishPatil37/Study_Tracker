import { NextRequest, NextResponse } from "next/server";
import { StudyOSRepository } from "@/data/storage";
import { computeDayCapacity } from "@/domain/calendar";
import { generateDateRangeIST, getTodayIST } from "@/domain/dates";
import { computeFeasibility } from "@/domain/forecasting";
import { computeReadinessSummary } from "@/domain/readiness";

export async function GET(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id") || "default-user";
    const repo = new StudyOSRepository(userId);

    const profile = repo.getProfile();
    const subjects = repo.getSubjects();
    const timeBlocks = repo.getTimeBlocks();
    const tasks = repo.getTasks();
    const courses = repo.getCourses();
    const lectures = repo.getLectures();
    const assignments = repo.getAssignments();
    const activeSession = repo.getActiveSession();
    const mocks = repo.getMockTests();
    const errors = repo.getErrorItems();
    const attendance = repo.getAttendanceRecords();
    const dayOverridesList = repo.getDayOverrides();
    const planVersions = repo.getPlanVersions();
    const attempts = repo.getQuestionAttempts();

    // Build day overrides map
    const dayOverridesMap = new Map<string, { minutes: number; reason: string }>();
    for (const o of dayOverridesList) {
      dayOverridesMap.set(o.localDate, { minutes: o.minutes, reason: o.reason });
    }

    // Build confirmed college dates set from attendance records
    const confirmedCollegeDates = new Set<string>();
    const confirmedLeaveDates = new Set<string>();
    for (const rec of attendance) {
      if (rec.plannedAttendance) {
        confirmedCollegeDates.add(rec.localDate);
      } else {
        confirmedLeaveDates.add(rec.localDate);
      }
    }

    // Generate daily capacities anchored cleanly from today -> exam date (never showing expired Oct/Nov cards)
    const today = getTodayIST();
    const startDate = today > "2026-10-21" ? today : "2026-10-21";
    const endDate = profile.targetExamDate || "2027-02-06";
    const dateRange = generateDateRangeIST(
      startDate <= endDate ? startDate : endDate,
      endDate
    );

    const holidayCap =
      timeBlocks.morningMinutes + timeBlocks.afternoonMinutes + timeBlocks.nightRecallMinutes;

    const dayCapacities = dateRange.map((date) =>
      computeDayCapacity(date, {
        holidayFocusedMinutes: holidayCap || 450,
        offCollegeWeekdayFocusedMinutes: holidayCap || 450,
        confirmedCollegeDates,
        confirmedLeaveDates,
        dayOverrides: dayOverridesMap,
      })
    );

    // Compute live feasibility forecast (excluding SmartSight blocked commitments & canceled blobs)
    const feasibility = computeFeasibility(
      tasks.filter((t) => !t.isBlockedCommitment),
      dayCapacities,
      {
        currentLocalDate: today,
        examDate: endDate,
      }
    );

    // Compute marks-predictive readiness summary (lectures vs PYQ correct/attempted vs review due vs mock net score)
    const readiness = computeReadinessSummary({
      today,
      subjects,
      courses,
      lectures,
      attempts,
      errors,
      mocks,
    });

    return NextResponse.json({
      success: true,
      data: {
        today,
        profile,
        subjects,
        timeBlocks,
        tasks,
        courses,
        lectures,
        assignments,
        activeSession,
        mocks,
        errors,
        attendance,
        dayOverrides: dayOverridesList,
        dayCapacities,
        feasibility,
        readiness,
        planVersions,
        questions: repo.getQuestionItems(),
        attempts,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load state" },
      { status: 500 }
    );
  }
}
