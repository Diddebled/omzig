import { describe, expect, test } from "vitest";
import { insertDeck, type NewDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";

const questions: NewDeck["questions"] = [
  { type: "mcq", prompt: "Pick B", choices: ["A", "B", "C"], answer: "B", accepted_answers: [], explanation: "B is right.", source_quote: "B." },
  { type: "true_false", prompt: "The sky is blue.", choices: [], answer: "True", accepted_answers: [], explanation: "", source_quote: "" },
];

async function setup() {
  const api = await startApi();
  const tokens = { paul: await api.join("Paul"), alex: await api.join("Alex"), sam: await api.join("Sam") };
  const id = async (t: string) => (await api.call("GET", "/api/me", undefined, t)).body.id as number;
  const ids = { paul: await id(tokens.paul), alex: await id(tokens.alex), sam: await id(tokens.sam) };
  const befriend = async (a: keyof typeof tokens, b: keyof typeof tokens) => {
    await api.call("POST", "/api/friends", { nickname: b }, tokens[a]);
    await api.call("POST", `/api/friends/${ids[a]}/accept`, undefined, tokens[b]);
  };
  const deck = insertDeck(api.db, ids.paul, { title: "Biology", sourceLabel: "bio.pdf", visibility: "private", questions }, new Date());
  return { api, tokens, ids, befriend, deck };
}

describe("deck page", () => {
  test("the owner sees the deck with its questions, answers and edit rights", async () => {
    const { api, tokens, deck } = await setup();
    const res = await api.call("GET", `/api/decks/${deck}`, undefined, tokens.paul);
    expect(res.status).toBe(200);
    expect(res.body.deck).toMatchObject({ id: deck, title: "Biology", sourceLabel: "bio.pdf", visibility: "private", owner: "Paul", mine: true, canEdit: true, sharedWith: [] });
    expect(res.body.questions).toEqual([
      { id: expect.any(Number), type: "mcq", prompt: "Pick B", choices: ["A", "B", "C"], answer: "B", acceptedAnswers: [], explanation: "B is right.", sourceQuote: "B.", flagged: false },
      { id: expect.any(Number), type: "true_false", prompt: "The sky is blue.", choices: ["True", "False"], answer: "True", acceptedAnswers: [], explanation: "", sourceQuote: "", flagged: false },
    ]);
  });

  test("a private deck is not found for anyone else", async () => {
    const { api, tokens, deck } = await setup();
    expect((await api.call("GET", `/api/decks/${deck}`, undefined, tokens.alex)).status).toBe(404);
  });
});

describe("sharing", () => {
  test("chosen friends can see the deck; other friends and strangers can't", async () => {
    const { api, tokens, ids, befriend, deck } = await setup();
    await befriend("paul", "alex");
    await befriend("paul", "sam");
    const res = await api.call("PATCH", `/api/decks/${deck}`, { visibility: "friends", sharedWith: [ids.alex] }, tokens.paul);
    expect(res.status).toBe(200);
    expect(res.body.deck).toMatchObject({ visibility: "friends", sharedWith: [ids.alex] });

    const seen = await api.call("GET", `/api/decks/${deck}`, undefined, tokens.alex);
    expect(seen.status).toBe(200);
    expect(seen.body.deck).toMatchObject({ owner: "Paul", mine: false, canEdit: false });
    expect(seen.body.deck.sharedWith).toBeUndefined();
    expect((await api.call("GET", "/api/home", undefined, tokens.alex)).body.decks.map((d: { title: string }) => d.title)).toEqual(["Biology"]);
    expect((await api.call("GET", `/api/decks/${deck}`, undefined, tokens.sam)).status).toBe(404);
  });

  test("a deck can only be shared with accepted friends", async () => {
    const { api, tokens, ids, deck } = await setup();
    const res = await api.call("PATCH", `/api/decks/${deck}`, { visibility: "friends", sharedWith: [ids.alex] }, tokens.paul);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("not_friends");
  });

  test("everyone can see an Everyone deck, and switching back to private hides it and clears the shares", async () => {
    const { api, tokens, ids, befriend, deck } = await setup();
    await befriend("paul", "alex");
    await api.call("PATCH", `/api/decks/${deck}`, { visibility: "friends", sharedWith: [ids.alex] }, tokens.paul);
    await api.call("PATCH", `/api/decks/${deck}`, { visibility: "everyone" }, tokens.paul);
    expect((await api.call("GET", `/api/decks/${deck}`, undefined, tokens.sam)).status).toBe(200);

    await api.call("PATCH", `/api/decks/${deck}`, { visibility: "private" }, tokens.paul);
    expect((await api.call("GET", `/api/decks/${deck}`, undefined, tokens.sam)).status).toBe(404);
    const back = await api.call("PATCH", `/api/decks/${deck}`, { visibility: "friends" }, tokens.paul);
    expect(back.body.deck.sharedWith).toEqual([]);
  });

  test("viewers can't change, flag or delete", async () => {
    const { api, tokens, deck } = await setup();
    await api.call("PATCH", `/api/decks/${deck}`, { visibility: "everyone" }, tokens.paul);
    const q = (await api.call("GET", `/api/decks/${deck}`, undefined, tokens.alex)).body.questions[0].id;
    expect((await api.call("PATCH", `/api/decks/${deck}`, { visibility: "private" }, tokens.alex)).status).toBe(403);
    expect((await api.call("DELETE", `/api/decks/${deck}`, undefined, tokens.alex)).status).toBe(403);
    expect((await api.call("PATCH", `/api/questions/${q}`, { flagged: true }, tokens.alex)).status).toBe(403);
    expect((await api.call("DELETE", `/api/questions/${q}`, undefined, tokens.alex)).status).toBe(403);
  });
});

describe("owner editing", () => {
  test("a flagged question stays listed for the owner, drops out for viewers and from the question count", async () => {
    const { api, tokens, deck } = await setup();
    await api.call("PATCH", `/api/decks/${deck}`, { visibility: "everyone" }, tokens.paul);
    const q = (await api.call("GET", `/api/decks/${deck}`, undefined, tokens.paul)).body.questions[0].id;
    expect((await api.call("PATCH", `/api/questions/${q}`, { flagged: true }, tokens.paul)).status).toBe(200);

    const owner = (await api.call("GET", `/api/decks/${deck}`, undefined, tokens.paul)).body;
    expect(owner.questions.map((x: { flagged: boolean }) => x.flagged)).toEqual([true, false]);
    const viewer = (await api.call("GET", `/api/decks/${deck}`, undefined, tokens.alex)).body;
    expect(viewer.questions.map((x: { prompt: string }) => x.prompt)).toEqual(["The sky is blue."]);
    expect((await api.call("GET", "/api/home", undefined, tokens.alex)).body.decks[0].questionCount).toBe(1);
  });

  test("the owner can delete a question, rename the deck, and delete the deck", async () => {
    const { api, tokens, deck } = await setup();
    const q = (await api.call("GET", `/api/decks/${deck}`, undefined, tokens.paul)).body.questions[0].id;
    expect((await api.call("DELETE", `/api/questions/${q}`, undefined, tokens.paul)).status).toBe(200);
    const renamed = await api.call("PATCH", `/api/decks/${deck}`, { title: "Bio 101" }, tokens.paul);
    expect(renamed.body.deck.title).toBe("Bio 101");
    expect(renamed.body.questions.map((x: { prompt: string }) => x.prompt)).toEqual(["The sky is blue."]);

    expect((await api.call("DELETE", `/api/decks/${deck}`, undefined, tokens.paul)).status).toBe(200);
    expect((await api.call("GET", `/api/decks/${deck}`, undefined, tokens.paul)).status).toBe(404);
    expect((await api.call("GET", "/api/home", undefined, tokens.paul)).body.decks).toEqual([]);
  });
});
