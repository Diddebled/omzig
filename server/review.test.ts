import { describe, expect, test } from "vitest";
import { insertDeck, type NewDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";

const fill = (n: number): NewDeck["questions"] =>
  Array.from({ length: n }, (_, i) => ({
    type: "fill",
    prompt: `Q${i + 1}`,
    choices: [],
    answer: `a${i + 1}`,
    accepted_answers: [],
    explanation: "",
    source_quote: "",
  }));

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Paul with a 25-question deck, plus Alex's private deck Paul can't see. The clock is movable. */
async function setup() {
  const clock = { now: new Date(2026, 11, 2, 9) };
  const api = await startApi({ now: () => clock.now });
  const paul = await api.join("Paul");
  const alex = await api.join("Alex");
  const id = async (t: string) => (await api.call("GET", "/api/me", undefined, t)).body.id as number;
  const paulDeck = insertDeck(api.db, await id(paul), { title: "Big", sourceLabel: "", visibility: "private", questions: fill(25) }, clock.now);
  const alexDeck = insertDeck(api.db, await id(alex), { title: "Secret", sourceLabel: "", visibility: "private", questions: fill(3) }, clock.now);
  const review = async (query = "") => api.call("GET", `/api/review${query}`, undefined, paul);
  /** Answers with the question's real answer when `right`. */
  const answerQ = async (q: { id: number; answer: string }, right: boolean, mode = "review") =>
    (await api.call("POST", "/api/answers", { questionId: q.id, mode, answer: right ? q.answer : "nope", inARow: 0 }, paul)).body;
  return { api, clock, paul, alex, paulDeck, alexDeck, review, answerQ };
}

type Q = { id: number; prompt: string; answer: string };

describe("review session", () => {
  test("starts with unseen questions from visible decks, at most 20 new a day", async () => {
    const { clock, review, answerQ } = await setup();
    const first = (await review()).body;
    expect(first.questions.map((q: Q) => q.prompt)).toEqual(Array.from({ length: 20 }, (_, i) => `Q${i + 1}`));
    expect(first).toMatchObject({ dueCount: 0, newCount: 20 });

    for (const q of first.questions) await answerQ(q, true);
    clock.now = new Date(2026, 11, 2, 9, 5);
    expect((await review()).body.questions).toEqual([]);

    clock.now = new Date(2026, 11, 3, 9);
    const nextDay = (await review()).body;
    expect(nextDay.newCount).toBe(5);
    expect(nextDay.questions.slice(-5).map((q: Q) => q.prompt)).toEqual(["Q21", "Q22", "Q23", "Q24", "Q25"]);
  });

  test("a wrong answer comes back sooner than a right one", async () => {
    const { clock, review, answerQ } = await setup();
    const [a, b] = (await review()).body.questions as Q[];
    const right = await answerQ(a!, true);
    const wrong = await answerQ(b!, false);
    expect(new Date(wrong.nextDue).getTime()).toBeLessThan(new Date(right.nextDue).getTime());

    clock.now = new Date(clock.now.getTime() + 5 * MIN);
    const soon = (await review()).body;
    expect(soon.dueCount).toBe(1);
    expect(soon.questions[0].id).toBe(b!.id);

    clock.now = new Date(clock.now.getTime() + 10 * MIN);
    expect((await review()).body.questions.slice(0, 2).map((q: Q) => q.id).sort()).toEqual([a!.id, b!.id].sort());
  });

  test("a card answered right twice graduates to days away, and home counts it when due", async () => {
    const { api, paul, clock, review, answerQ } = await setup();
    const [a] = (await review()).body.questions as Q[];
    await answerQ(a!, true);
    clock.now = new Date(clock.now.getTime() + 15 * MIN);
    const second = await answerQ(a!, true);
    expect(new Date(second.nextDue).getTime() - clock.now.getTime()).toBeGreaterThanOrEqual(24 * HOUR);

    expect((await api.call("GET", "/api/home", undefined, paul)).body.dueCount).toBe(0);
    clock.now = new Date(second.nextDue);
    expect((await api.call("GET", "/api/home", undefined, paul)).body.dueCount).toBe(1);
  });

  test("quiz answers don't schedule cards or use up new ones", async () => {
    const { review, answerQ } = await setup();
    const [a] = (await review()).body.questions as Q[];
    const res = await answerQ(a!, true, "quiz");
    expect(res.correct).toBe(true);
    expect(res.nextDue).toBeUndefined();
    expect((await review()).body.newCount).toBe(20);
  });

  test("can be limited to one deck, which must be visible", async () => {
    const { api, paul, review, alexDeck } = await setup();
    const mine = insertDeck(api.db, (await api.call("GET", "/api/me", undefined, paul)).body.id, { title: "Small", sourceLabel: "", visibility: "private", questions: fill(2) }, new Date(2026, 11, 2, 10));
    const one = (await review(`?deck=${mine}`)).body;
    expect(one.deck).toEqual({ id: mine, title: "Small" });
    expect(one.questions).toHaveLength(2);
    expect((await review(`?deck=${alexDeck}`)).status).toBe(404);
  });

  test("leaves out flagged questions, and cards whose deck stopped being visible", async () => {
    const { api, alex, clock, review, answerQ, paulDeck, alexDeck } = await setup();
    api.db.prepare("UPDATE questions SET flagged = 1 WHERE deck_id = ? AND position < 20").run(paulDeck);
    api.db.prepare("UPDATE decks SET visibility = 'everyone' WHERE id = ?").run(alexDeck);
    const session = (await review()).body.questions as Q[];
    expect(session.map((q) => q.prompt)).toEqual(["Q21", "Q22", "Q23", "Q24", "Q25", "Q1", "Q2", "Q3"]);

    for (const q of session.slice(5)) await answerQ(q, false);
    await api.call("PATCH", `/api/decks/${alexDeck}`, { visibility: "private" }, alex);
    clock.now = new Date(clock.now.getTime() + 5 * MIN);
    expect((await review()).body.questions.map((q: Q) => q.prompt)).toEqual(["Q21", "Q22", "Q23", "Q24", "Q25"]);
  });

  test("says when the next card is due once everything is done", async () => {
    const { api } = await setup();
    const sam = await api.join("Sam");
    const samId = (await api.call("GET", "/api/me", undefined, sam)).body.id;
    insertDeck(api.db, samId, { title: "Tiny", sourceLabel: "", visibility: "private", questions: fill(1) }, new Date());
    const queue = async () => (await api.call("GET", "/api/review", undefined, sam)).body;
    const before = await queue();
    expect(before.nextDue).toBeNull();
    const q = before.questions[0] as Q;
    const res = (await api.call("POST", "/api/answers", { questionId: q.id, mode: "review", answer: q.answer, inARow: 0 }, sam)).body;
    const after = await queue();
    expect(after.questions).toEqual([]);
    expect(after.nextDue).toBe(res.nextDue);
  });
});
