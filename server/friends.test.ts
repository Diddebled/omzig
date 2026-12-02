import { describe, expect, test } from "vitest";
import { startApi } from "./test/harness.ts";

async function twoProfiles() {
  const api = await startApi();
  const paul = await api.join("Paul");
  const alex = await api.join("Alex");
  return { api, paul, alex };
}

function names(list: Array<{ nickname: string }>) {
  return list.map((p) => p.nickname);
}

describe("friend requests", () => {
  test("a request by nickname shows as outgoing for the sender and incoming for the other device until accepted", async () => {
    const { api, paul, alex } = await twoProfiles();

    const sent = await api.call("POST", "/api/friends", { nickname: "alex" }, paul);
    expect(sent.status).toBe(201);
    expect(sent.body).toEqual({ friends: false, nickname: "Alex" });

    const paulView = (await api.call("GET", "/api/friends", undefined, paul)).body;
    expect(names(paulView.outgoing)).toEqual(["Alex"]);
    expect(paulView.friends).toEqual([]);
    const alexView = (await api.call("GET", "/api/friends", undefined, alex)).body;
    expect(names(alexView.incoming)).toEqual(["Paul"]);

    const accepted = await api.call("POST", `/api/friends/${paulView.outgoing[0].id}/accept`, undefined, alex);
    expect(accepted.status).toBe(409);
    const realAccept = await api.call("POST", `/api/friends/${alexView.incoming[0].id}/accept`, undefined, alex);
    expect(realAccept.status).toBe(200);

    const after = (await api.call("GET", "/api/friends", undefined, paul)).body;
    expect(names(after.friends)).toEqual(["Alex"]);
    expect(after.outgoing).toEqual([]);
    expect(names((await api.call("GET", "/api/friends", undefined, alex)).body.friends)).toEqual(["Paul"]);
  });

  test("declining removes the request for both sides", async () => {
    const { api, paul, alex } = await twoProfiles();
    await api.call("POST", "/api/friends", { nickname: "Alex" }, paul);
    const from = (await api.call("GET", "/api/friends", undefined, alex)).body.incoming[0].id;

    expect((await api.call("DELETE", `/api/friends/${from}`, undefined, alex)).status).toBe(200);
    expect((await api.call("GET", "/api/friends", undefined, alex)).body).toEqual({ friends: [], incoming: [], outgoing: [] });
    expect((await api.call("GET", "/api/friends", undefined, paul)).body).toEqual({ friends: [], incoming: [], outgoing: [] });
  });

  test("requesting someone who already asked you makes you friends", async () => {
    const { api, paul, alex } = await twoProfiles();
    await api.call("POST", "/api/friends", { nickname: "Alex" }, paul);
    const back = await api.call("POST", "/api/friends", { nickname: "Paul" }, alex);
    expect(back.status).toBe(200);
    expect(names((await api.call("GET", "/api/friends", undefined, paul)).body.friends)).toEqual(["Alex"]);
  });

  test("rejects unknown nicknames, yourself, and repeat requests", async () => {
    const { api, paul } = await twoProfiles();
    const unknown = await api.call("POST", "/api/friends", { nickname: "Nobody" }, paul);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe("unknown_nickname");

    const self = await api.call("POST", "/api/friends", { nickname: "paul" }, paul);
    expect(self.status).toBe(400);
    expect(self.body.error.code).toBe("self_request");

    await api.call("POST", "/api/friends", { nickname: "Alex" }, paul);
    const again = await api.call("POST", "/api/friends", { nickname: "Alex" }, paul);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("already_requested");
  });
});

describe("removing a friend", () => {
  test("ends the friendship for both and drops decks they had shared with each other", async () => {
    const { api, paul, alex } = await twoProfiles();
    await api.call("POST", "/api/friends", { nickname: "Alex" }, paul);
    const paulId = (await api.call("GET", "/api/friends", undefined, alex)).body.incoming[0].id;
    await api.call("POST", `/api/friends/${paulId}/accept`, undefined, alex);

    const alexId = (await api.call("GET", "/api/me", undefined, alex)).body.id;
    const deck = api.db
      .prepare("INSERT INTO decks (owner_id, title, visibility, created_at) VALUES (?, 'Alex deck', 'friends', '2026-12-02') RETURNING id")
      .get(alexId) as { id: number };
    api.db.prepare("INSERT INTO deck_shares (deck_id, profile_id) VALUES (?, ?)").run(deck.id, paulId);
    expect(names((await api.call("GET", "/api/home", undefined, paul)).body.decks.map((d: { title: string }) => ({ nickname: d.title })))).toEqual(["Alex deck"]);

    expect((await api.call("DELETE", `/api/friends/${alexId}`, undefined, paul)).status).toBe(200);
    expect((await api.call("GET", "/api/friends", undefined, alex)).body.friends).toEqual([]);
    expect((await api.call("GET", "/api/home", undefined, paul)).body.decks).toEqual([]);
  });
});

describe("friends leaderboard on home", () => {
  test("ranks me and my friends by XP earned since Monday, with streaks", async () => {
    // Wednesday 2 December 2026, local noon.
    const now = new Date(2026, 11, 2, 12);
    const api = await startApi({ now: () => now });
    const paul = await api.join("Paul");
    const alex = await api.join("Alex");
    await api.join("Stranger");
    await api.call("POST", "/api/friends", { nickname: "Alex" }, paul);
    const paulId = (await api.call("GET", "/api/me", undefined, paul)).body.id;
    await api.call("POST", `/api/friends/${paulId}/accept`, undefined, alex);

    const ids = Object.fromEntries(
      (api.db.prepare("SELECT id, nickname FROM profiles").all() as Array<{ id: number; nickname: string }>).map((r) => [r.nickname, r.id]),
    ) as Record<"Paul" | "Alex" | "Stranger", number>;
    api.db.prepare("UPDATE profiles SET streak = 4, last_study_day = '2026-12-01' WHERE id = ?").run(ids.Alex);
    api.db.prepare("UPDATE profiles SET streak = 1, last_study_day = '2026-12-02' WHERE id = ?").run(ids.Paul);
    const deck = api.db
      .prepare("INSERT INTO decks (owner_id, title, created_at) VALUES (?, 'D', '2026-12-01') RETURNING id")
      .get(ids.Paul) as { id: number };
    const q = api.db
      .prepare("INSERT INTO questions (deck_id, position, type, prompt, answer) VALUES (?, 0, 'fill', 'p', 'a') RETURNING id")
      .get(deck.id) as { id: number };
    const review = api.db.prepare(
      "INSERT INTO reviews (profile_id, question_id, mode, correct, xp, day, answered_at) VALUES (?, ?, 'quiz', 1, ?, ?, '')",
    );
    review.run(ids.Paul, q.id, 10, "2026-11-30"); // Monday: counts
    review.run(ids.Paul, q.id, 12, "2026-12-02");
    review.run(ids.Alex, q.id, 30, "2026-12-01");
    review.run(ids.Alex, q.id, 500, "2026-11-29"); // last Sunday: doesn't count
    review.run(ids.Stranger, q.id, 900, "2026-12-02"); // not a friend

    const home = (await api.call("GET", "/api/home", undefined, paul)).body;
    expect(home.leaderboard).toEqual([
      { id: ids.Alex, nickname: "Alex", weekXp: 30, streak: 4, me: false },
      { id: ids.Paul, nickname: "Paul", weekXp: 22, streak: 1, me: true },
    ]);
  });
});
