import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  computeNextSchedule,
  isDue,
  countDue,
  dueNotePaths,
  NoteSchedule,
  SchedulerData,
} from "../src/scheduler";

// Mirrors scheduler.ts's private addDays() so expectations stay correct
// regardless of what "now" the fake clock is set to.
function expectedDueDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, Math.round(days)));
  return d.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 15, 12, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("computeNextSchedule - first review (no prior schedule)", () => {
  it("passing score (quality 4) gives ease 2.5 and a 1-day interval", () => {
    const s = computeNextSchedule(undefined, 80);
    expect(s.reviewCount).toBe(1);
    expect(s.ease).toBeCloseTo(2.5, 6);
    expect(s.intervalDays).toBe(1);
    expect(s.dueDate).toBe(expectedDueDate(1));
    expect(s.lastScore).toBe(80);
  });

  it("failing score (quality 1) still uses a 1-day interval but drops ease", () => {
    const s = computeNextSchedule(undefined, 20);
    expect(s.intervalDays).toBe(1);
    expect(s.ease).toBeCloseTo(1.96, 6);
  });

  it("a zero score drops ease further than a low-but-nonzero score", () => {
    const zero = computeNextSchedule(undefined, 0);
    const low = computeNextSchedule(undefined, 20);
    expect(zero.ease).toBeLessThan(low.ease);
    expect(zero.ease).toBeCloseTo(1.7, 6);
  });
});

describe("computeNextSchedule - score clamping", () => {
  it("clamps an over-100 average the same as a perfect 100", () => {
    const over = computeNextSchedule(undefined, 110);
    const perfect = computeNextSchedule(undefined, 100);
    expect(over.ease).toBeCloseTo(perfect.ease, 6);
    expect(over.intervalDays).toBe(perfect.intervalDays);
  });

  it("clamps a negative average the same as a zero score", () => {
    const negative = computeNextSchedule(undefined, -10);
    const zero = computeNextSchedule(undefined, 0);
    expect(negative.ease).toBeCloseTo(zero.ease, 6);
    expect(negative.intervalDays).toBe(zero.intervalDays);
  });
});

describe("computeNextSchedule - ease floor", () => {
  it("never lets ease drop below 1.3 across repeated failures", () => {
    const first = computeNextSchedule(undefined, 0);
    expect(first.ease).toBeCloseTo(1.7, 6);
    const second = computeNextSchedule(first, 0);
    // Unfloored this would be 1.7 - 0.8 = 0.9; the scheduler must floor it.
    expect(second.ease).toBe(1.3);
    const third = computeNextSchedule(second, 0);
    expect(third.ease).toBe(1.3);
  });
});

describe("computeNextSchedule - interval growth across sessions", () => {
  it("grows 1 -> 6 -> round(interval*ease) on consecutive passing sessions", () => {
    const s1 = computeNextSchedule(undefined, 80); // quality 4, reviewCount 1
    expect(s1.intervalDays).toBe(1);

    const s2 = computeNextSchedule(s1, 80); // reviewCount 2 -> fixed 6 days
    expect(s2.intervalDays).toBe(6);
    expect(s2.dueDate).toBe(expectedDueDate(6));

    const s3 = computeNextSchedule(s2, 80); // reviewCount 3 -> round(6 * 2.5) = 15
    expect(s3.intervalDays).toBe(15);
    expect(s3.dueDate).toBe(expectedDueDate(15));

    const s4 = computeNextSchedule(s3, 80); // reviewCount 4 -> round(15 * 2.5) = 38
    expect(s4.intervalDays).toBe(38);
  });

  it("resets to a 1-day interval after a failing session, even deep into a streak", () => {
    let s: NoteSchedule | undefined = undefined;
    for (let i = 0; i < 3; i++) s = computeNextSchedule(s, 90);
    expect(s!.intervalDays).toBeGreaterThan(1);

    const failed = computeNextSchedule(s, 10); // quality 1 -> reset
    expect(failed.intervalDays).toBe(1);
    expect(failed.reviewCount).toBe(4);
  });
});

describe("isDue", () => {
  it("a note that was never reviewed is not due", () => {
    expect(isDue(undefined)).toBe(false);
  });

  it("a note due exactly today is due", () => {
    const schedule: NoteSchedule = { ease: 2.5, intervalDays: 1, dueDate: todayIso(), lastScore: 80, reviewCount: 1 };
    expect(isDue(schedule)).toBe(true);
  });

  it("a note overdue from the past is due", () => {
    const schedule: NoteSchedule = { ease: 2.5, intervalDays: 1, dueDate: "2020-01-01", lastScore: 80, reviewCount: 1 };
    expect(isDue(schedule)).toBe(true);
  });

  it("a note due in the future is not due", () => {
    const schedule: NoteSchedule = { ease: 2.5, intervalDays: 30, dueDate: "2099-01-01", lastScore: 80, reviewCount: 1 };
    expect(isDue(schedule)).toBe(false);
  });
});

describe("countDue", () => {
  // Built inside each test (not at describe-collection time) so todayIso()
  // reflects the fake clock installed by beforeEach.
  function buildData(): SchedulerData {
    return {
      "due-past.md": { ease: 2.5, intervalDays: 1, dueDate: "2020-01-01", lastScore: 50, reviewCount: 1 },
      "due-today.md": { ease: 2.5, intervalDays: 1, dueDate: todayIso(), lastScore: 50, reviewCount: 1 },
      "not-due.md": { ease: 2.5, intervalDays: 30, dueDate: "2099-01-01", lastScore: 90, reviewCount: 2 },
    };
  }

  it("counts only due notes among the given existing paths", () => {
    const data = buildData();
    const all = new Set(["due-past.md", "due-today.md", "not-due.md", "never-reviewed.md"]);
    expect(countDue(data, all)).toBe(2);
  });

  it("ignores schedule entries for paths that no longer exist in the vault", () => {
    const data = buildData();
    const onlyOne = new Set(["due-past.md"]);
    expect(countDue(data, onlyOne)).toBe(1);
  });

  it("returns 0 when nothing is due", () => {
    const data = buildData();
    const all = new Set(["not-due.md"]);
    expect(countDue(data, all)).toBe(0);
  });
});

describe("dueNotePaths", () => {
  const data: SchedulerData = {
    "b-due-later.md": { ease: 2.5, intervalDays: 1, dueDate: "2020-01-05", lastScore: 50, reviewCount: 1 },
    "a-due-earliest.md": { ease: 2.5, intervalDays: 1, dueDate: "2020-01-01", lastScore: 50, reviewCount: 1 },
    "c-not-due.md": { ease: 2.5, intervalDays: 30, dueDate: "2099-01-01", lastScore: 90, reviewCount: 2 },
  };
  const existing = ["b-due-later.md", "a-due-earliest.md", "c-not-due.md", "never-reviewed.md"];

  it("returns only due notes, sorted earliest due date first regardless of input order", () => {
    const result = dueNotePaths(data, existing);
    expect(result).toEqual(["a-due-earliest.md", "b-due-later.md"]);
  });

  it("excludes never-reviewed notes even though they exist in the vault", () => {
    const result = dueNotePaths(data, existing);
    expect(result).not.toContain("never-reviewed.md");
  });

  it("returns an empty array when nothing is due", () => {
    expect(dueNotePaths(data, ["c-not-due.md"])).toEqual([]);
  });
});
