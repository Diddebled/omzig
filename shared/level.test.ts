import { expect, test } from "vitest";
import { levelFromXp } from "./level.ts";

test("level 1 starts at 0 XP and needs 100 XP to reach level 2", () => {
  expect(levelFromXp(0)).toEqual({ level: 1, into: 0, needed: 100 });
  expect(levelFromXp(99)).toEqual({ level: 1, into: 99, needed: 100 });
});

test("each level needs 100 XP more than the one before", () => {
  expect(levelFromXp(100)).toEqual({ level: 2, into: 0, needed: 200 });
  expect(levelFromXp(350)).toEqual({ level: 3, into: 50, needed: 300 });
  expect(levelFromXp(4500)).toEqual({ level: 10, into: 0, needed: 1000 });
});
