import { describe, expect, test } from "vitest";
import { insertDeck, type NewDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";

const questions: NewDeck["questions"] = [
  { type: "mcq", prompt: "Pick B", choices: ["A", "B", "C"], answer: "B", accepted_answers: [], explanation: "B is right.", source_quote: "" },
  { type: "short", prompt: "Why?", choices: [], answer: "Because.", accepted_answers: [], explanation: "", source_quote: "" },
];

async function setup(now = () => new Date(2026, 11, 2, 12)) {
  const api = await startApi({ now });
  const paul = await api.join("Paul");
  const alex = await api.join("Alex");
  const paulId = (await api.call("GET", "/api/me", undefined, paul)).body.id;
  const deck = insertDeck(api.db, paulId, { title: "D", sourceLabel: "", visibility: "private", questions }, now());
  const [mcq, short] = (await api.call("GET", `/api/decks/${deck}`, undefined, paul)).body.questions.map((q: { id: number }) => q.id);
  return { api, paul, alex, mcq, short };
}

describe("answering in quiz mode", () => {
  test("a right answer earns 10 XP, starts the streak and is recorded", async () => {
    const { api, paul, mcq } = await setup();
    const res = await api.call("POST", "/api/answers", { questionId: mcq, mode: "quiz", answer: "B", inARow: 0 }, paul);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ grade: "correct", correct: true, xp: 10, inARow: 1, profile: { xp: 10, streak: 1 } });
    const me = (await api.call("GET", "/api/me", undefined, paul)).body;
    expect(me).toMatchObject({ xp: 10, streak: 1, lastStudyDay: "2026-12-02" });
    const home = (await api.call("GET", "/api/home", undefined, paul)).body;
    expect(home.leaderboard[0].weekXp).toBe(10);
  });

  test("the combo adds 2 XP per answer in a row", async () => {
    const { api, paul, mcq } = await setup();
    const res = await api.call("POST", "/api/answers", { questionId: mcq, mode: "quiz", answer: "B", inARow: 3 }, paul);
    expect(res.body).toMatchObject({ xp: 16, inARow: 4 });
  });

  test("a wrong answer breaks the combo, earns nothing, but still counts for the streak", async () => {
    const { api, paul, mcq } = await setup();
    const res = await api.call("POST", "/api/answers", { questionId: mcq, mode: "quiz", answer: "A", inARow: 5 }, paul);
    expect(res.body).toEqual({ grade: "wrong", correct: false, xp: 0, inARow: 0, profile: { xp: 0, streak: 1 } });
  });

  test("a short answer without AI asks the player to grade themselves, then records their call", async () => {
    const { api, paul, short } = await setup();
    const ask = await api.call("POST", "/api/answers", { questionId: short, mode: "quiz", answer: "because", inARow: 0 }, paul);
    expect(ask.body).toEqual({ grade: "needs_self_grade", reason: "AI grading is off, so check this one yourself." });
    expect((await api.call("GET", "/api/me", undefined, paul)).body.xp).toBe(0);

    const self = await api.call("POST", "/api/answers", { questionId: short, mode: "quiz", answer: "because", selfGrade: true, inARow: 0 }, paul);
    expect(self.body).toMatchObject({ grade: "correct", correct: true, xp: 10 });
  });

  test("questions in decks you can't see can't be answered", async () => {
    const { api, alex, mcq } = await setup();
    expect((await api.call("POST", "/api/answers", { questionId: mcq, mode: "quiz", answer: "B", inARow: 0 }, alex)).status).toBe(404);
  });
});

describe("streak shown on the profile", () => {
  test("is 0 when the last answer was before yesterday", async () => {
    let now = new Date(2026, 11, 2, 12);
    const { api, paul, mcq } = await setup(() => now);
    await api.call("POST", "/api/answers", { questionId: mcq, mode: "quiz", answer: "B", inARow: 0 }, paul);
    now = new Date(2026, 11, 3, 12);
    expect((await api.call("GET", "/api/me", undefined, paul)).body.streak).toBe(1);
    now = new Date(2026, 11, 4, 12);
    expect((await api.call("GET", "/api/me", undefined, paul)).body.streak).toBe(0);
    const res = await api.call("POST", "/api/answers", { questionId: mcq, mode: "quiz", answer: "B", inARow: 0 }, paul);
    expect(res.body.profile.streak).toBe(1);
  });
});
