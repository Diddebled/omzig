import { describe, expect, test } from "vitest";
import { insertDeck, type NewDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";

const oneQuestion: NewDeck["questions"] = [
  { type: "true_false", prompt: "The sky is blue.", choices: [], answer: "True", accepted_answers: [], explanation: "", source_quote: "" },
];

function deck(title: string, visibility: NewDeck["visibility"]): NewDeck {
  return { title, sourceLabel: "notes.pdf", visibility, questions: oneQuestion };
}

function profileId(api: Awaited<ReturnType<typeof startApi>>, nickname: string): number {
  return (api.db.prepare("SELECT id FROM profiles WHERE nickname = ?").get(nickname) as { id: number }).id;
}

describe("home", () => {
  test("needs a profile", async () => {
    const api = await startApi();
    expect((await api.call("GET", "/api/home")).status).toBe(401);
  });

  test("shows XP level, streak and nothing due for a new device", async () => {
    const api = await startApi();
    const token = await api.join("Paul");
    const home = await api.call("GET", "/api/home", undefined, token);
    expect(home.status).toBe(200);
    expect(home.body.profile.nickname).toBe("Paul");
    expect(home.body.level).toEqual({ level: 1, into: 0, needed: 100 });
    expect(home.body.dueCount).toBe(0);
    expect(home.body.decks).toEqual([]);
  });

  test("lists my decks, decks for everyone, and friend decks shared with me, but not other private decks", async () => {
    const api = await startApi();
    const me = await api.join("Paul");
    await api.join("Alex");
    const alex = profileId(api, "Alex");
    const paul = profileId(api, "Paul");
    const now = new Date("2026-12-02T10:00:00Z");

    insertDeck(api.db, paul, deck("My notes", "private"), now);
    insertDeck(api.db, alex, deck("Alex public", "everyone"), now);
    insertDeck(api.db, alex, deck("Alex secret", "private"), now);
    const shared = insertDeck(api.db, alex, deck("Alex shared with Paul", "friends"), now);
    insertDeck(api.db, alex, deck("Alex shared with nobody", "friends"), now);
    api.db.prepare("INSERT INTO deck_shares (deck_id, profile_id) VALUES (?, ?)").run(shared, paul);

    const home = await api.call("GET", "/api/home", undefined, me);
    const titles = home.body.decks.map((d: { title: string }) => d.title).sort();
    expect(titles).toEqual(["Alex public", "Alex shared with Paul", "My notes"]);

    const mine = home.body.decks.find((d: { title: string }) => d.title === "My notes");
    expect(mine).toMatchObject({ owner: "Paul", mine: true, questionCount: 1, sourceLabel: "notes.pdf", visibility: "private" });
    const theirs = home.body.decks.find((d: { title: string }) => d.title === "Alex public");
    expect(theirs).toMatchObject({ owner: "Alex", mine: false });
  });
});
