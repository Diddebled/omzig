import { describe, expect, test } from "vitest";
import { currentStreak, nextStreak, xpForAnswer } from "./game.ts";

describe("XP", () => {
  test("10 for a correct answer plus 2 for each correct answer before it in a row, capped at +10", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map((inARow) => xpForAnswer(true, inARow))).toEqual([10, 12, 14, 16, 18, 20, 20, 20]);
  });

  test("nothing for a wrong answer", () => {
    expect(xpForAnswer(false, 0)).toBe(0);
  });
});

describe("streak", () => {
  test("a first answer ever starts a 1 day streak", () => {
    expect(nextStreak({ streak: 0, lastStudyDay: null }, "2026-12-02")).toEqual({ streak: 1, lastStudyDay: "2026-12-02" });
  });

  test("answering again the same day keeps it", () => {
    expect(nextStreak({ streak: 3, lastStudyDay: "2026-12-02" }, "2026-12-02")).toEqual({ streak: 3, lastStudyDay: "2026-12-02" });
  });

  test("answering the next day grows it, across a month end", () => {
    expect(nextStreak({ streak: 3, lastStudyDay: "2026-11-30" }, "2026-12-01")).toEqual({ streak: 4, lastStudyDay: "2026-12-01" });
  });

  test("a missed day starts over at 1", () => {
    expect(nextStreak({ streak: 9, lastStudyDay: "2026-11-29" }, "2026-12-01")).toEqual({ streak: 1, lastStudyDay: "2026-12-01" });
  });
});

describe("shown streak", () => {
  test("drops to 0 once a whole day passes with no answer", () => {
    expect(currentStreak({ streak: 5, lastStudyDay: "2026-12-01" }, "2026-12-02")).toBe(5);
    expect(currentStreak({ streak: 5, lastStudyDay: "2026-11-30" }, "2026-12-02")).toBe(0);
  });
});
