import { describe, it, expect } from "vitest";
import {
  calculateEffectiveMinutes,
  calculateSelectedWorkload,
  computeCourseProgress,
  computeDeadlinePace,
  createSeedLecturesV2,
  formatMinutesHM,
  formatTimestamp,
  parseTimestampToSeconds,
  rebalanceCourseLectures,
  SEED_COURSE_VARIANTS,
} from "../../src/domain/workload";
import {
  addDaysIST,
  diffDaysIST,
  formatToISTDateString,
  getDayOfWeekIST,
  isWeekendIST,
  parseISTDate,
} from "../../src/domain/dates";

describe("Workload and V2 Course Data Engine", () => {
  it("matches screenshot exact remaining numbers: P&S/PNC 26h 25m, DBMS ~71h (75h - L1 4h), DWM 10h = 107h 25m (71h 37m @ 1.5x)", () => {
    const lectures = createSeedLecturesV2();
    const pStatsCourse = SEED_COURSE_VARIANTS.find((c) => c.id === "course-p-stats")!;
    const dbmsCourse = SEED_COURSE_VARIANTS.find((c) => c.id === "course-dbms-75h")!;
    const dwmCourse = SEED_COURSE_VARIANTS.find((c) => c.id === "course-dwm")!;

    const pProg = computeCourseProgress(pStatsCourse, lectures);
    expect(pProg.totalLectures).toBe(19);
    expect(pProg.doneLectures).toBe(8);
    expect(pProg.remainingLectures).toBe(11);
    expect(pProg.remainingVideoMinutes).toBe(26 * 60 + 25); // 1585m = 26h 25m
    expect(pProg.remainingRangeLabel).toBe("11 (L9–L19)");

    const dProg = computeCourseProgress(dbmsCourse, lectures);
    expect(dProg.totalLectures).toBe(21);
    expect(dProg.doneLectures).toBe(1);
    expect(dProg.remainingLectures).toBe(20);
    expect(dProg.remainingVideoMinutes).toBe(71 * 60); // 4260m = 71h
    expect(dProg.hasEstimated).toBe(true);
    expect(dProg.remainingRangeLabel).toBe("20 (L2–L21)");

    const dwmProg = computeCourseProgress(dwmCourse, lectures);
    expect(dwmProg.remainingVideoMinutes).toBe(10 * 60); // 600m = 10h

    const totalRem =
      pProg.remainingVideoMinutes + dProg.remainingVideoMinutes + dwmProg.remainingVideoMinutes;
    expect(formatMinutesHM(totalRem)).toBe("107h 25m");
    expect(formatMinutesHM(totalRem / 1.5)).toBe("71h 37m");
  });

  it("includes LA 35h, Algo 35h, Python+DSA 35h, Calculus <=8h, and removes DBMS 35h/92h & Calculus 35h", () => {
    const workload = calculateSelectedWorkload(SEED_COURSE_VARIANTS);
    expect(workload.warnings).toHaveLength(0);
    const la = SEED_COURSE_VARIANTS.find((c) => c.id === "course-la")!;
    const algo = SEED_COURSE_VARIANTS.find((c) => c.id === "course-algo")!;
    const py = SEED_COURSE_VARIANTS.find((c) => c.id === "course-py-dsa")!;
    const calcCrash = SEED_COURSE_VARIANTS.find((c) => c.id === "course-calc-crash")!;
    const pStats = SEED_COURSE_VARIANTS.find((c) => c.id === "course-p-stats")!;
    const dbms = SEED_COURSE_VARIANTS.find((c) => c.id === "course-dbms-75h")!;
    const dwm = SEED_COURSE_VARIANTS.find((c) => c.id === "course-dwm")!;

    expect(la.totalLectures).toBe(16);
    expect(la.sourceRuntimeHours).toBe(35);
    expect(algo.totalLectures).toBe(17);
    expect(algo.sourceRuntimeHours).toBe(35);
    expect(py.totalLectures).toBe(19);
    expect(py.sourceRuntimeHours).toBe(35);
    expect(calcCrash.selected).toBe(true);
    expect(calcCrash.sourceRuntimeHours).toBeLessThanOrEqual(8);

    // Unused variants removed
    expect(SEED_COURSE_VARIANTS.find((c) => c.id === "course-calc")).toBeUndefined();
    expect(SEED_COURSE_VARIANTS.find((c) => c.id === "course-dbms-crash")).toBeUndefined();
    expect(SEED_COURSE_VARIANTS.find((c) => c.id === "course-dbms-full")).toBeUndefined();

    // Fixed Dec 2026 deadlines from schedule screenshot
    expect(pStats.deadlineLocalDate).toBe("2026-12-24");
    expect(dbms.deadlineLocalDate).toBe("2026-12-29");
    expect(dwm.deadlineLocalDate).toBe("2026-12-31");
  });

  it("auto-calculates daily pace from a selected course deadline", () => {
    const pace = computeDeadlinePace({
      today: "2026-12-21",
      deadlineDate: "2026-12-24",
      remainingVideoMinutes: 1585, // 26h 25m
      remainingLectures: 11,
      playbackSpeed: 1.5,
    });
    expect(pace.daysLeft).toBe(4); // Dec 21, 22, 23, 24 inclusive
    expect(pace.videoMinutesPerDay).toBe(397);
    expect(pace.lecturesPerDay).toBe(2.8);
  });

  it("rebalances DBMS remaining estimated lectures when L1 actual runtime is updated", () => {
    const lectures = createSeedLecturesV2().map((l) =>
      l.id === "lec-course-dbms-75h-1"
        ? { ...l, runtimeMinutes: 210, runtimeSeconds: 210 * 60, isEstimated: false } // 3h 30m actual
        : l
    );
    const rebalanced = rebalanceCourseLectures(lectures, "course-dbms-75h", 75 * 60);
    const dbmsCourse = SEED_COURSE_VARIANTS.find((c) => c.id === "course-dbms-75h")!;
    const prog = computeCourseProgress(dbmsCourse, rebalanced);
    // 75h - 3h 30m = 71h 30m (4290m)
    expect(prog.remainingVideoMinutes).toBe(71 * 60 + 30);
  });

  it("warns if duplicate variants for the same subject are active simultaneously", () => {
    const bothActive = [
      ...SEED_COURSE_VARIANTS,
      { ...SEED_COURSE_VARIANTS[0], id: "course-p-stats-dup", selected: true },
    ];
    const workload = calculateSelectedWorkload(bothActive);
    expect(workload.warnings.length).toBeGreaterThan(0);
    expect(workload.warnings[0]).toContain("DUPLICATE COURSE SELECTION");
  });

  it("parses and formats flexible video timestamps (1:20 / 2:02 -> 42m left)", () => {
    expect(parseTimestampToSeconds("1:20")).toBe(80 * 60);
    expect(parseTimestampToSeconds("2:02")).toBe(122 * 60);
    expect(parseTimestampToSeconds("1h 20m")).toBe(80 * 60);
    expect(parseTimestampToSeconds("42m")).toBe(42 * 60);
    expect(formatTimestamp(80 * 60)).toBe("1:20");
    expect(formatTimestamp(122 * 60)).toBe("2:02");
  });

  it("multiplies source runtime directly by multiplier without dividing by playback speed", () => {
    const effective = calculateEffectiveMinutes(35 * 60, 2.0);
    expect(effective).toBe(4200);
    expect(() => calculateEffectiveMinutes(-10, 1.5)).toThrow();
    expect(() => calculateEffectiveMinutes(60, 0.5)).toThrow();
  });
});

describe("IST Date Arithmetic", () => {
  it("preserves exact calendar date in Asia/Kolkata timezone", () => {
    const d = parseISTDate("2026-10-21");
    expect(formatToISTDateString(d)).toBe("2026-10-21");
  });

  it("adds days accurately across month and year boundaries", () => {
    expect(addDaysIST("2026-10-21", 1)).toBe("2026-10-22");
    expect(addDaysIST("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDaysIST("2026-12-31", 1)).toBe("2027-01-01");
    expect(diffDaysIST("2026-10-21", "2027-02-06")).toBe(108);
  });

  it("accurately identifies weekends and day of week in IST", () => {
    expect(getDayOfWeekIST("2026-10-21")).toBe(3);
    expect(isWeekendIST("2026-10-21")).toBe(false);
    expect(getDayOfWeekIST("2026-10-24")).toBe(6);
    expect(isWeekendIST("2026-10-24")).toBe(true);
    expect(getDayOfWeekIST("2026-10-25")).toBe(0);
    expect(isWeekendIST("2026-10-25")).toBe(true);
    expect(getDayOfWeekIST("2027-01-26")).toBe(2);
    expect(isWeekendIST("2027-01-26")).toBe(false);
  });
});
