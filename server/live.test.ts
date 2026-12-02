import { describe, expect, test } from "vitest";
import { WebSocket } from "ws";
import { insertDeck } from "./decks.ts";
import { startApi } from "./test/harness.ts";

type Msg = { t: string; [key: string]: any };

/** A socket that queues what the server sends, so a test can wait for the message it expects. */
async function connect(base: string, token: string) {
  const ws = new WebSocket(`${base.replace("http", "ws")}/ws?token=${token}`);
  const inbox: Msg[] = [];
  const waiters: Array<() => void> = [];
  ws.on("message", (data) => {
    inbox.push(JSON.parse(String(data)));
    waiters.splice(0).forEach((w) => w());
  });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  return {
    send: (msg: Msg) => ws.send(JSON.stringify(msg)),
    /** Resolves with the first message (old or new) that matches, dropping everything before it. */
    async next(match: (m: Msg) => boolean = () => true): Promise<Msg> {
      for (;;) {
        const i = inbox.findIndex(match);
        if (i >= 0) return inbox.splice(0, i + 1).pop()!;
        await new Promise<void>((resolve, reject) => {
          waiters.push(resolve);
          setTimeout(() => reject(new Error(`no matching message; got ${JSON.stringify(inbox)}`)), 2000);
        });
      }
    },
    close: () => new Promise((resolve) => (ws.once("close", resolve), ws.close())),
  };
}

const phase = (p: string) => (m: Msg) => m.t === "state" && m.view.phase === p;

async function setup(env: Record<string, string> = {}) {
  let clock = new Date("2026-12-02T10:00:00Z").getTime();
  const api = await startApi({ env, now: () => new Date(clock) });
  const host = await api.join("Paul");
  const ana = await api.join("Ana");
  const hostId = (await api.call("GET", "/api/me", undefined, host)).body.id;
  const deck = insertDeck(
    api.db,
    hostId,
    {
      title: "Capitals",
      sourceLabel: "",
      visibility: "private",
      questions: [
        { type: "mcq", prompt: "Capital of France?", choices: ["Paris", "Lyon", "Nice", "Lille"], answer: "Paris", accepted_answers: [], explanation: "", source_quote: "" },
        { type: "short", prompt: "Why Paris?", choices: [], answer: "History.", accepted_answers: [], explanation: "", source_quote: "" },
        { type: "true_false", prompt: "Lyon is in Spain.", choices: ["True", "False"], answer: "False", accepted_answers: [], explanation: "", source_quote: "" },
      ],
    },
    new Date(),
  );
  const host_ = (body: Record<string, unknown>, token = host, adminToken?: string) => api.call("POST", "/api/rooms", { deckId: deck, mode: "race", seconds: 20, ...body }, token, adminToken);
  return { api, host, ana, deck, hostRoom: host_, advance: (ms: number) => (clock += ms), tick: () => api.app.live.tickAll() };
}

describe("hosting a room", () => {
  test("gives a 6 digit code for a deck the host can see", async () => {
    const { hostRoom } = await setup();
    const res = await hostRoom({});
    expect(res.status).toBe(201);
    expect(res.body.code).toMatch(/^[1-9]\d{5}$/);
  });

  test("a deck the host can't see can't be hosted, and the admin can host any deck", async () => {
    const { api, ana, hostRoom } = await setup({ ADMIN_PASSWORD: "pw" });
    expect((await hostRoom({}, ana)).status).toBe(404);
    const adminToken = (await api.call("POST", "/api/admin/login", { password: "pw" }, ana)).body.token;
    expect((await hostRoom({}, ana, adminToken)).status).toBe(201);
  });

  test("a deck with only short answers can't be played live", async () => {
    const { api, host } = await setup();
    const me = (await api.call("GET", "/api/me", undefined, host)).body.id;
    const only = insertDeck(api.db, me, { title: "Essays", sourceLabel: "", visibility: "private", questions: [{ type: "short", prompt: "Why?", choices: [], answer: "x", accepted_answers: [], explanation: "", source_quote: "" }] }, new Date());
    const res = await api.call("POST", "/api/rooms", { deckId: only, mode: "race", seconds: 20 }, host);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("no_playable_questions");
  });
});

describe("playing over the socket", () => {
  test("a device without a profile can't connect", async () => {
    const { api } = await setup();
    await expect(connect(api.base, "nope")).rejects.toThrow(/401/);
  });

  test("host and player play a question through to the next one", async () => {
    const { api, host, ana, hostRoom, advance, tick } = await setup();
    const { code } = (await hostRoom({})).body;
    const screen = await connect(api.base, host);
    screen.send({ t: "host", code });
    expect(await screen.next(phase("lobby"))).toMatchObject({ role: "host", code, deckTitle: "Capitals", view: { players: [] } });

    const phone = await connect(api.base, ana);
    phone.send({ t: "join", code, nickname: "Ana" });
    expect(await phone.next(phase("lobby"))).toMatchObject({ role: "player", view: { me: { nickname: "Ana" } } });
    expect((await screen.next((m) => m.t === "state" && m.view.players.length === 1)).view.players[0].nickname).toBe("Ana");

    screen.send({ t: "start" });
    const question = await phone.next(phase("question"));
    expect(question.view).toMatchObject({ questionCount: 2, question: { prompt: "Capital of France?" } });
    expect(question.view.question.answer).toBeUndefined();

    advance(5000);
    phone.send({ t: "answer", given: "Paris" });
    expect((await phone.next(phase("reveal"))).view.reveal).toMatchObject({ result: "correct", points: 875 });
    expect((await screen.next(phase("reveal"))).view.reveal).toMatchObject({ answer: "Paris", counts: { Paris: 1 } });

    advance(5000);
    tick();
    expect((await phone.next(phase("question"))).view.question.prompt).toBe("Lyon is in Spain.");
  });

  test("only the host can run the game", async () => {
    const { api, ana, hostRoom } = await setup();
    const { code } = (await hostRoom({})).body;
    const phone = await connect(api.base, ana);
    phone.send({ t: "join", code, nickname: "Ana" });
    await phone.next(phase("lobby"));
    phone.send({ t: "start" });
    expect(await phone.next((m) => m.t === "error")).toMatchObject({ code: "not_host" });
    phone.send({ t: "host", code });
    expect(await phone.next((m) => m.t === "error")).toMatchObject({ code: "not_host" });
  });

  test("a wrong room code is refused", async () => {
    const { api, ana } = await setup();
    const phone = await connect(api.base, ana);
    phone.send({ t: "join", code: "999999", nickname: "Ana" });
    expect(await phone.next((m) => m.t === "error")).toMatchObject({ code: "room_not_found" });
  });

  test("a phone that drops out comes back to the game with its score", async () => {
    const { api, host, ana, hostRoom, advance } = await setup();
    const { code } = (await hostRoom({})).body;
    const screen = await connect(api.base, host);
    screen.send({ t: "host", code });
    let phone = await connect(api.base, ana);
    phone.send({ t: "join", code, nickname: "Ana" });
    await phone.next(phase("lobby"));
    screen.send({ t: "start" });
    await phone.next(phase("question"));
    phone.send({ t: "answer", given: "Paris" });
    await phone.next(phase("reveal"));

    await phone.close();
    expect((await screen.next((m) => m.t === "state" && m.view.players[0]?.connected === false)).view.players[0].nickname).toBe("Ana");
    advance(1000);
    phone = await connect(api.base, ana);
    phone.send({ t: "join", code, nickname: "Ana" });
    expect((await phone.next(phase("reveal"))).view.me).toMatchObject({ score: 1000 });
  });
});
