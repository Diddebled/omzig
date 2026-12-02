export type Level = { level: number; into: number; needed: number };

/** Level L needs 100 * L XP to reach level L + 1. */
export function levelFromXp(xp: number): Level {
  let level = 1;
  let into = Math.max(0, Math.floor(xp));
  while (into >= level * 100) {
    into -= level * 100;
    level++;
  }
  return { level, into, needed: level * 100 };
}
