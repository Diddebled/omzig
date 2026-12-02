import { describe, expect, test } from "vitest";
import { gradeAnswer } from "./grading.ts";

const mcq = { type: "mcq" as const, choices: ["Ribosome", "Mitochondrion", "Golgi"], answer: "Mitochondrion", acceptedAnswers: [] };
const tf = { type: "true_false" as const, choices: ["True", "False"], answer: "False", acceptedAnswers: [] };
const fill = (answer: string, acceptedAnswers: string[] = []) => ({ type: "fill" as const, choices: [], answer, acceptedAnswers });

describe("multiple choice and true/false", () => {
  test("only the exact choice is right", () => {
    expect(gradeAnswer(mcq, "Mitochondrion")).toBe("correct");
    expect(gradeAnswer(mcq, "Ribosome")).toBe("wrong");
    expect(gradeAnswer(mcq, "mitochondria")).toBe("wrong");
  });

  test("true/false ignores case", () => {
    expect(gradeAnswer(tf, "false")).toBe("correct");
    expect(gradeAnswer(tf, "True")).toBe("wrong");
  });
});

describe("fill in the blank", () => {
  test("ignores case, spacing, punctuation, accents and a leading article", () => {
    expect(gradeAnswer(fill("Cytoplasm"), "  the cytoplasm. ")).toBe("correct");
    expect(gradeAnswer(fill("Pangaea"), "PANGAEA!")).toBe("correct");
    expect(gradeAnswer(fill("Café au lait"), "cafe  au lait")).toBe("correct");
  });

  test("accepts listed alternatives", () => {
    expect(gradeAnswer(fill("cytoplasm", ["cytosol"]), "Cytosol")).toBe("correct");
  });

  test("forgives one typo in a medium word and two in a long one", () => {
    expect(gradeAnswer(fill("nucleus"), "nucleas")).toBe("correct");
    expect(gradeAnswer(fill("nucleus"), "nuclaas")).toBe("wrong");
    expect(gradeAnswer(fill("photosynthesis"), "fotosynthesis")).toBe("correct");
    expect(gradeAnswer(fill("photosynthesis"), "photosinthesys")).toBe("correct");
    expect(gradeAnswer(fill("photosynthesis"), "fotosinthesys")).toBe("wrong");
  });

  test("short words and numbers must match exactly", () => {
    expect(gradeAnswer(fill("iron"), "irn")).toBe("wrong");
    expect(gradeAnswer(fill("4.5 billion"), "4.6 billion")).toBe("wrong");
    expect(gradeAnswer(fill("1912"), "1912")).toBe("correct");
  });

  test("a blank answer is wrong", () => {
    expect(gradeAnswer(fill("iron"), "   ")).toBe("wrong");
  });
});

describe("short answer", () => {
  test("can't be graded locally", () => {
    expect(gradeAnswer({ type: "short", choices: [], answer: "Because", acceptedAnswers: [] }, "because")).toBe("needs_ai");
  });
});
