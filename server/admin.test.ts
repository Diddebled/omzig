import { describe, expect, test } from "vitest";
import { insertDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";
import { stubAi } from "./test/stub-ai.ts";

const PASSWORD = "correct horse";

async function setup(env: Record<string, string> = { ADMIN_PASSWORD: PASSWORD }) {
  let clock = new Date("2026-12-02T10:00:00Z");
  const api = await startApi({ env, now: () => clock });
  const tick = (ms: number) => (clock = new Date(clock.getTime() + ms));
  const login = (password: string) => api.call("POST", "/api/admin/login", { password });
  const admin = async () => (await login(PASSWORD)).body.token as string;
  return { api, tick, login, admin };
}

describe("admin login", () => {
  test("with no ADMIN_PASSWORD there is no admin", async () => {
    const { api, login } = await setup({});
    expect((await api.call("GET", "/api/admin/status")).body).toEqual({ available: false, admin: false });
    const res = await login("");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("admin_off");
  });

  test("the right password gives a 30-day session", async () => {
    const { api, tick, admin } = await setup();
    const token = await admin();
    expect((await api.call("GET", "/api/admin/status", undefined, undefined, token)).body).toEqual({ available: true, admin: true });
    expect((await api.call("GET", "/api/admin", undefined, undefined, token)).status).toBe(200);
    tick(29 * 86_400_000);
    expect((await api.call("GET", "/api/admin", undefined, undefined, token)).status).toBe(200);
    tick(2 * 86_400_000);
    expect((await api.call("GET", "/api/admin", undefined, undefined, token)).status).toBe(401);
  });

  test("a wrong password is refused, and 5 wrong tries lock login for a minute", async () => {
    const { tick, login } = await setup();
    const first = await login("guess");
    expect(first.status).toBe(401);
    expect(first.body.error.code).toBe("wrong_password");
    for (let i = 0; i < 4; i++) await login("guess");
    const locked = await login(PASSWORD);
    expect(locked.status).toBe(429);
    expect(locked.body.error.message).toBe("Too many wrong tries. Wait a minute, then try again.");
    tick(61_000);
    expect((await login(PASSWORD)).status).toBe(200);
  });

  test("logging out ends the session", async () => {
    const { api, admin } = await setup();
    const token = await admin();
    await api.call("POST", "/api/admin/logout", undefined, undefined, token);
    expect((await api.call("GET", "/api/admin", undefined, undefined, token)).status).toBe(401);
  });

  test("admin routes refuse a device without a session", async () => {
    const { api } = await setup();
    const paul = await api.join("Paul");
    const paulId = (await api.call("GET", "/api/me", undefined, paul)).body.id;
    for (const [method, path] of [
      ["GET", "/api/admin"],
      ["POST", `/api/admin/devices/${paulId}/reset-ai`],
      ["POST", `/api/admin/devices/${paulId}/block-ai`],
    ] as const) {
      const res = await api.call(method, path, method === "POST" ? { blocked: true } : undefined, paul, "not-a-session");
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("not_admin");
    }
  });
});

describe("the admin page", () => {
  test("lists every deck and every device, with today's AI use and spend", async () => {
    const ai = await stubAi([JSON.stringify({ explanation: "x" })]);
    const { api, admin } = await setup({ ADMIN_PASSWORD: PASSWORD, ...ai.env });
    const paul = await api.join("Paul");
    const me = (await api.call("GET", "/api/me", undefined, paul)).body;
    const deck = insertDeck(
      api.db,
      me.id,
      { title: "Secret", sourceLabel: "", visibility: "private", questions: [{ type: "short", prompt: "Why?", choices: [], answer: "Because.", accepted_answers: [], explanation: "", source_quote: "" }] },
      new Date(),
    );
    const question = (await api.call("GET", `/api/decks/${deck}`, undefined, paul)).body.questions[0].id;
    await api.call("POST", "/api/explain", { questionId: question, answer: "dunno" }, paul);

    const page = (await api.call("GET", "/api/admin", undefined, undefined, await admin())).body;
    expect(page.decks).toEqual([{ id: deck, title: "Secret", owner: "Paul", visibility: "private", questions: 1 }]);
    expect(page.devices).toEqual([
      {
        id: me.id,
        nickname: "Paul",
        xp: 0,
        streak: 0,
        lastSeenAt: "2026-12-02T10:00:00.000Z",
        recoveryCode: expect.stringMatching(/\S/),
        aiBlocked: false,
        aiToday: { calls: 1, inputTokens: 100, outputTokens: 20, limitReached: false },
      },
    ]);
    expect(page.aiToday).toMatchObject({ calls: 1, inputTokens: 100, outputTokens: 20, usd: expect.any(Number) });
  });

  test("resetting a device's limit lets it use AI again today; blocking stops it", async () => {
    const ai = await stubAi([JSON.stringify({ explanation: "one" }), JSON.stringify({ explanation: "two" })]);
    const { api, admin } = await setup({ ADMIN_PASSWORD: PASSWORD, AI_DAILY_EXPLAIN: "1", ...ai.env });
    const paul = await api.join("Paul");
    const me = (await api.call("GET", "/api/me", undefined, paul)).body;
    const deck = insertDeck(api.db, me.id, { title: "D", sourceLabel: "", visibility: "private", questions: [{ type: "short", prompt: "Why?", choices: [], answer: "B", accepted_answers: [], explanation: "", source_quote: "" }] }, new Date());
    const question = (await api.call("GET", `/api/decks/${deck}`, undefined, paul)).body.questions[0].id;
    const explain = () => api.call("POST", "/api/explain", { questionId: question, answer: "x" }, paul);
    const token = await admin();

    expect((await explain()).status).toBe(200);
    expect((await explain()).status).toBe(429);
    const limited = async () => (await api.call("GET", "/api/admin", undefined, undefined, token)).body.devices[0].aiToday.limitReached;
    expect(await limited()).toBe(true);
    await api.call("POST", `/api/admin/devices/${me.id}/reset-ai`, undefined, undefined, token);
    expect(await limited()).toBe(false);
    expect((await explain()).status).toBe(200);

    await api.call("POST", `/api/admin/devices/${me.id}/block-ai`, { blocked: true }, undefined, token);
    expect((await explain()).body.error.code).toBe("ai_blocked");
    expect((await api.call("GET", "/api/admin", undefined, undefined, token)).body.devices[0].aiBlocked).toBe(true);
  });

  test("an admin can open, edit and delete someone else's private deck, and skips AI caps", async () => {
    const ai = await stubAi([JSON.stringify({ explanation: "one" }), JSON.stringify({ explanation: "two" })]);
    const { api, admin } = await setup({ ADMIN_PASSWORD: PASSWORD, AI_DAILY_EXPLAIN: "1", ...ai.env });
    const paul = await api.join("Paul");
    const mira = await api.join("Mira");
    const paulId = (await api.call("GET", "/api/me", undefined, paul)).body.id;
    const deck = insertDeck(api.db, paulId, { title: "Mine", sourceLabel: "", visibility: "private", questions: [{ type: "short", prompt: "Why?", choices: [], answer: "B", accepted_answers: [], explanation: "", source_quote: "" }] }, new Date());
    const token = await admin();

    expect((await api.call("GET", `/api/decks/${deck}`, undefined, mira)).status).toBe(404);
    const opened = await api.call("GET", `/api/decks/${deck}`, undefined, mira, token);
    expect(opened.body.deck).toMatchObject({ title: "Mine", canEdit: true });
    const question = opened.body.questions[0].id;
    for (let i = 0; i < 2; i++) {
      expect((await api.call("POST", "/api/explain", { questionId: question, answer: "x" }, mira, token)).status).toBe(200);
    }
    const answered = await api.call("POST", "/api/answers", { questionId: question, mode: "quiz", answer: "B", selfGrade: true, inARow: 0 }, mira, token);
    expect(answered.body.grade).toBe("correct");
    expect((await api.call("PATCH", `/api/decks/${deck}`, { title: "Renamed" }, mira, token)).status).toBe(200);
    expect((await api.call("DELETE", `/api/decks/${deck}`, undefined, mira, token)).status).toBe(200);
  });
});
