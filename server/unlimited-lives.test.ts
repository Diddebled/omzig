import { expect, test } from "vitest";
import { insertDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";

test("hundreds of wrong answers never lock quiz practice", async () => {
  const now = new Date(2026, 11, 2, 12);
  const api = await startApi({ now: () => now });
  const token = await api.join("Learner");
  const profile = (await api.call("GET", "/api/me", undefined, token)).body;
  const deck = insertDeck(api.db, profile.id, {
    title: "Practice", sourceLabel: "", visibility: "private", questions: [
      { type: "fill", prompt: "2 + 2?", choices: [], answer: "4", accepted_answers: [], explanation: "", source_quote: "" },
    ],
  }, now);
  const questionId = (await api.call("GET", `/api/decks/${deck}`, undefined, token)).body.questions[0].id;
  const answer = (given: string) => api.call("POST", "/api/answers", {
    questionId, mode: "quiz", answer: given, inARow: 0,
  }, token);
  for (let i = 0; i < 300; i++) {
    const response = await answer("3");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ grade: "wrong", xp: 0, inARow: 0 });
  }
  const correct = await answer("4");
  expect(correct.status).toBe(200);
  expect(correct.body).toMatchObject({ grade: "correct", xp: 10, inARow: 1 });
  expect(api.db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE profile_id = ?").get(profile.id)).toEqual({ n: 301 });
}, 30_000);
