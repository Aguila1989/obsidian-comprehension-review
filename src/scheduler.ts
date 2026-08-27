// SM-2 style scheduler: tracks per-note review state and computes the next due date
// from the average comprehension score of a review session.

export interface NoteSchedule {
  /** SM-2 "easiness factor". Starts at 2.5, drifts with performance, floors at 1.3. */
  ease: number;
  /** Current interval, in days, until the note is due again. */
  intervalDays: number;
  /** ISO date string (yyyy-mm-dd) the note next becomes due. */
  dueDate: string;
  /** Average score (0-100) from the most recently completed session. */
  lastScore: number;
  /** How many completed review sessions this note has had. */
  reviewCount: number;
}

export interface SchedulerData {
  [path: string]: NoteSchedule;
}

const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;

/** Converts a 0-100 average score into an SM-2 style quality grade 0-5. */
function scoreToQuality(avgScore: number): number {
  return Math.max(0, Math.min(5, Math.round((avgScore / 100) * 5)));
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, Math.round(days)));
  return d.toISOString().slice(0, 10);
}

/**
 * Computes the next schedule for a note given its previous schedule (if any)
 * and the average score of the just-completed review session.
 */
export function computeNextSchedule(prev: NoteSchedule | undefined, avgScore: number): NoteSchedule {
  const quality = scoreToQuality(avgScore);
  const prevEase = prev?.ease ?? DEFAULT_EASE;
  const prevInterval = prev?.intervalDays ?? 0;
  const reviewCount = (prev?.reviewCount ?? 0) + 1;

  // Standard SM-2 ease update.
  let ease = prevEase + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (ease < MIN_EASE) ease = MIN_EASE;

  let intervalDays: number;
  if (quality < 3) {
    // Failed / weak understanding: reset to a short interval so it comes back soon.
    intervalDays = 1;
  } else if (reviewCount <= 1 || prevInterval <= 0) {
    intervalDays = 1;
  } else if (reviewCount === 2) {
    intervalDays = 6;
  } else {
    intervalDays = Math.round(prevInterval * ease);
  }

  return {
    ease,
    intervalDays,
    dueDate: addDays(intervalDays),
    lastScore: avgScore,
    reviewCount,
  };
}

export function isDue(schedule: NoteSchedule | undefined): boolean {
  if (!schedule) return false; // never reviewed -> not scheduled, so not due
  return schedule.dueDate <= todayIso();
}

export function countDue(data: SchedulerData, existingPaths: Set<string>): number {
  let count = 0;
  for (const path of existingPaths) {
    if (isDue(data[path])) count++;
  }
  return count;
}

export function dueNotePaths(data: SchedulerData, existingPaths: string[]): string[] {
  return existingPaths
    .filter((p) => isDue(data[p]))
    .sort((a, b) => {
      const da = data[a]?.dueDate ?? "";
      const db = data[b]?.dueDate ?? "";
      return da.localeCompare(db);
    });
}
