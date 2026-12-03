import { describe, expect, test } from "vitest";
import { gradeAnswer } from "./grading.ts";

const fill = (answer: string, acceptedAnswers: string[] = []) => ({ type: "fill" as const, choices: [], answer, acceptedAnswers });

describe("numeric fill answers", () => {
  test.each([
    ["1/2", "0.5"], ["-3/4", "−0.75"], ["2/4", "1 / 2"],
    ["1e-3", "0.001"], ["1000", "1e3"], [".5", "+0.50"],
    ["-0", "0"], ["2/-4", "-0.5"], ["9007199254740993", "9007199254740993.0"],
    ["4.5 billion", "4.5 billion"], ["2x + 1", "2x+1"],
  ])("accepts %s and %s", (answer, given) => {
    expect(gradeAnswer(fill(answer), given)).toBe("correct");
  });

  test.each([
    ["-5", "5"], ["1/2", "-1/2"], ["1/2", "1 2"],
    ["1e-3", "1e3"], ["1/3", "0.333"], ["0", "1/0"],
    ["2x+1", "2x-1"], ["3 m/s", "3 m s"], ["5 m", "5 M"],
    ["9007199254740992", "9007199254740993"], ["0", "1e999999999"],
    ["4.5 billion", "4.6 billion"], ["2", "2+0"],
  ])("rejects %s and %s", (answer, given) => {
    expect(gradeAnswer(fill(answer), given)).toBe("wrong");
  });

  test("accepts equivalent listed alternatives", () => {
    expect(gradeAnswer(fill("half", ["1/2"]), "0.50")).toBe("correct");
  });
});
