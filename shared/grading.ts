import type { QuestionType } from "./question.ts";
import { equalNumbers, numericText, numericValue } from "./numeric.ts";

export type Gradable = { type: QuestionType; choices: string[]; answer: string; acceptedAnswers: string[] };
export type Grade = "correct" | "wrong" | "needs_ai";

/** Lowercase, no accents, no punctuation (decimal points kept), single spaces, no leading article. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.]/gu, " ")
    .replace(/\.(?!\d)|(?<!\d)\./g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

/** Typos forgiven for an answer this long: none up to 4 letters or with digits, 1 up to 7, then 2. */
function typosAllowed(answer: string): number {
  if (/\d/.test(answer) || answer.length <= 4) return 0;
  return answer.length <= 7 ? 1 : 2;
}

export function gradeAnswer(question: Gradable, given: string): Grade {
  switch (question.type) {
    case "mcq":
      return given === question.answer ? "correct" : "wrong";
    case "true_false":
      return given.trim().toLowerCase() === question.answer.toLowerCase() ? "correct" : "wrong";
    case "fill": {
      const typed = normalize(given);
      if (!typed) return "wrong";
      const givenNumber = numericValue(given);
      const ok = [question.answer, ...question.acceptedAnswers].some((option) => {
        const targetNumber = numericValue(option);
        if (givenNumber || targetNumber) return !!givenNumber && !!targetNumber && equalNumbers(givenNumber, targetNumber);
        // The ordinary word normalizer removes minus signs and other meaningful operators.
        if (/\d/.test(option) || /\d/.test(given)) return numericText(option) === numericText(given);
        const target = normalize(option);
        return target === typed || editDistance(target, typed) <= typosAllowed(target);
      });
      return ok ? "correct" : "wrong";
    }
    case "short":
      return "needs_ai";
  }
}
