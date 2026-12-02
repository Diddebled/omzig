import { describe, expect, test } from "vitest";
import { insertDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";
import { stubAi } from "./test/stub-ai.ts";

const verdict = (correct: boolean, feedback: string) => JSON.stringify({ correct, feedback });

const now = new Date("2026-12-02T10:00:00Z");

async function setup(contents: string[], env: Record<string, string> = {}, withAi = true) {
  const ai = await stubAi(contents);
  const api = await startApi({ env: withAi ? { ...ai.env, ...env } : env, now: () => now });
  const paul = await api.join("Paul");
  const alex = await api.join("Alex");
  const paulId = (await api.call("GET", "/api/me", undefined, paul)).body.id;
  const deck = insertDeck(
    api.db,
    paulId,
    {
      title: "Earth",
      sourceLabel: "",
      visibility: "private",
      questions: [
        { type: "short", prompt: "Why did iron sink to the core?", choices: [], answer: "It is denser than rock.", accepted_answers: ["density"], explanation: "Dense things sink.", source_quote: "" },
        { type: "short", prompt: "What made the Moon?", choices: [], answer: "A giant impact.", accepted_answers: ["impact"], explanation: "", source_quote: "" },
      ],
    },
    new Date(),
  );
  const [first, second] = (await api.call("GET", `/api/decks/${deck}`, undefined, paul)).body.questions.map((q: { id: number }) => q.id);
  const answer = (questionId: number, text: string, extra: Record<string, unknown> = {}, token = paul) =>
    api.call("POST", "/api/answers", { questionId, mode: "quiz", answer: text, inARow: 0, ...extra }, token);
  const explain = (questionId: number, text: string, token = paul) => api.call("POST", "/api/explain", { questionId, answer: text }, token);
  const overrule = (questionId: number, text: string, inARow = 0) => api.call("POST", "/api/answers/overrule", { questionId, answer: text, inARow }, paul);
  const calls = () => api.db.prepare("SELECT action FROM ai_calls ORDER BY id").all().map((r) => (r as { action: string }).action);
  return { api, ai, paul, alex, first, second, answer, explain, overrule, calls };
}

describe("short answers graded by AI", () => {
  test("a right answer in other words earns XP, with the AI's one-line feedback", async () => {
    const { ai, first, answer, calls } = await setup([verdict(true, "Yes: iron is denser, so it sank.")]);
    const res = await answer(first, "because iron is heavier than the rock around it");
    expect(res.body).toMatchObject({ grade: "correct", correct: true, xp: 10, feedback: "Yes: iron is denser, so it sank." });
    const sent = JSON.stringify(ai.seen[0]!.body.messages);
    expect(sent).toContain("because iron is heavier than the rock around it");
    expect(sent).toContain("It is denser than rock.");
    expect(calls()).toEqual(["grade"]);
  });

  test("a wrong verdict earns nothing", async () => {
    const { first, answer } = await setup([verdict(false, "That's about heat, not density.")]);
    expect((await answer(first, "it was hot")).body).toMatchObject({ grade: "wrong", xp: 0, feedback: "That's about heat, not density." });
  });

  test("an answer the player graded themselves never goes to the AI", async () => {
    const { ai, first, answer } = await setup([verdict(false, "no")]);
    expect((await answer(first, "density", { selfGrade: true })).body).toMatchObject({ grade: "correct" });
    expect(ai.seen).toHaveLength(0);
  });
});

describe("overruling the AI with \"I was right\"", () => {
  test("turns a wrong verdict into a right answer, with its XP and in-a-row count", async () => {
    const { api, paul, first, answer, overrule } = await setup([verdict(false, "That's about heat.")]);
    await answer(first, "iron is heavier", { inARow: 2 });
    const res = await overrule(first, "iron is heavier", 2);
    expect(res.body).toMatchObject({ grade: "correct", correct: true, inARow: 3, xp: 14 });
    expect(api.db.prepare("SELECT correct FROM reviews").all()).toEqual([{ correct: 1 }]);
    expect((await api.call("GET", "/api/me", undefined, paul)).body.xp).toBe(14);
  });

  test("in review, the card comes back as if the answer had been graded right", async () => {
    const { first, second, answer, overrule } = await setup([verdict(false, "No."), verdict(true, "Yes.")]);
    await answer(first, "iron is heavier", { mode: "review" });
    const overruled = await overrule(first, "iron is heavier");
    const right = await answer(second, "an impact", { mode: "review" });
    expect(overruled.body.nextDue).toBe(right.body.nextDue);
  });

  test("only a wrong short answer can be overruled", async () => {
    const { first, second, answer, overrule } = await setup([verdict(true, "Yes.")]);
    await answer(first, "density");
    expect((await overrule(first, "density")).status).toBe(409);
    expect((await overrule(second, "anything")).status).toBe(409);
  });
});

describe("falling back to grading yourself", () => {
  test("with AI off, the player grades themselves and is told why", async () => {
    const { first, answer } = await setup([], {}, false);
    expect((await answer(first, "density")).body).toEqual({ grade: "needs_self_grade", reason: "AI grading is off, so check this one yourself." });
  });

  test("at the daily grading limit, the next answer falls back without calling the AI", async () => {
    const { ai, first, second, answer } = await setup([verdict(true, "Right.")], { AI_DAILY_GRADE: "1" });
    expect((await answer(first, "density")).body.grade).toBe("correct");
    expect((await answer(second, "an impact")).body).toEqual({
      grade: "needs_self_grade",
      reason: "AI grading has hit today's limit on this device, so check this one yourself.",
    });
    expect(ai.seen).toHaveLength(1);
  });

  test("when the AI fails, the player grades themselves and the spent tokens are still counted", async () => {
    const { first, answer, calls } = await setup(["{bad", "{bad"]);
    expect((await answer(first, "density")).body).toEqual({ grade: "needs_self_grade", reason: "AI grading didn't work this time, so check this one yourself." });
    expect(calls()).toEqual(["grade"]);
  });
});

describe("Explain more", () => {
  test("explains the right answer against what the player said", async () => {
    const { ai, first, explain, calls } = await setup([JSON.stringify({ explanation: "Iron is denser than rock, so it sank while Earth was molten." })]);
    const res = await explain(first, "it was hot");
    expect(res.body).toEqual({ explanation: "Iron is denser than rock, so it sank while Earth was molten." });
    expect(JSON.stringify(ai.seen[0]!.body.messages)).toContain("it was hot");
    expect(calls()).toEqual(["explain"]);
  });

  test("says why when AI can't help, and hides decks the player can't see", async () => {
    const off = await setup([], {}, false);
    const res = await off.explain(off.first, "x");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("ai_not_configured");

    const on = await setup([JSON.stringify({ explanation: "x" })]);
    expect((await on.explain(on.first, "x", on.alex)).status).toBe(404);
    expect(on.ai.seen).toHaveLength(0);
  });
});
