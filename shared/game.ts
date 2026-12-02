/** XP for one answer. `inARow` counts this answer among the correct answers in a row. */
export function xpForAnswer(correct: boolean, inARow: number): number {
  if (!correct) return 0;
  return 10 + Math.min(10, 2 * Math.max(0, inARow - 1));
}

export type StreakState = { streak: number; lastStudyDay: string | null };

function dayBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d - 1));
  return date.toISOString().slice(0, 10);
}

/** The streak after answering on `today` (local YYYY-MM-DD). */
export function nextStreak(state: StreakState, today: string): StreakState {
  if (state.lastStudyDay === today) return { streak: Math.max(1, state.streak), lastStudyDay: today };
  if (state.lastStudyDay === dayBefore(today)) return { streak: state.streak + 1, lastStudyDay: today };
  return { streak: 1, lastStudyDay: today };
}

/** The streak to show on `today`: still alive if the last answer was today or yesterday. */
export function currentStreak(state: StreakState, today: string): number {
  return state.lastStudyDay === today || state.lastStudyDay === dayBefore(today) ? state.streak : 0;
}
