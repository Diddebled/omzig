import { randomInt } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Server as SecureServer } from "node:https";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import type { Db } from "./db.ts";
import { accessDeck, deckQuestions, type Viewer } from "./decks.ts";
import { HttpError } from "./http.ts";
import { allowedSocketOrigin, HEARTBEAT_MS, MAX_SOCKET_BACKLOG, snapshotKey } from "./network.ts";
import type { ProfileRow } from "./profiles.ts";
import { Room, RoomError, playableQuestions } from "./room.ts";

/**
 * Live multiplayer: rooms by code, and the `/ws` socket that phones and host screens use.
 * The socket only carries messages; every rule lives in `Room`.
 */

export const hostRoomSchema = z.object({
  deckId: z.number().int(),
  mode: z.enum(["race", "survival"]),
  seconds: z.union([z.literal(10), z.literal(20), z.literal(30)]),
  lives: z.number().int().min(1).max(5).default(3),
});

const messageSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("host"), code: z.string() }),
  z.object({ t: z.literal("join"), code: z.string(), nickname: z.string() }),
  z.object({ t: z.literal("answer"), given: z.string().max(500) }),
  z.object({ t: z.enum(["start", "pause", "resume", "skip", "end"]) }),
]);

type Live = { code: string; deckTitle: string; room: Room; sockets: Set<Client>; idleSince: number | null };
type Client = { ws: WebSocket; profile: ProfileRow; code: string | null; role: "host" | "player" | null; lastState?: string };

const tickMs = 250;
/** A room nobody is connected to is closed after this long. */
const idleLimitMs = 30 * 60 * 1000;

export function createLive(db: Db, now: () => Date, joinOrigin?: string) {
  const rooms = new Map<string, Live>();
  const ms = () => now().getTime();

  function newCode() {
    for (;;) {
      const code = String(randomInt(100000, 1000000));
      if (!rooms.has(code)) return code;
    }
  }

  function hostRoom(viewer: Viewer, input: z.infer<typeof hostRoomSchema>) {
    const { row } = accessDeck(db, viewer, input.deckId);
    const questions = playableQuestions(deckQuestions(db, input.deckId, false));
    if (questions.length === 0) {
      throw new HttpError(409, "no_playable_questions", "This deck only has short answers, which don't work live. Add multiple choice, true or false or fill in questions.");
    }
    const code = newCode();
    const room = new Room({ hostId: viewer.id, mode: input.mode, seconds: input.seconds, lives: input.lives, questions });
    rooms.set(code, { code, deckTitle: row.title, room, sockets: new Set(), idleSince: ms() });
    return { code };
  }

  function send(ws: WebSocket, msg: unknown): boolean {
    if (ws.readyState !== ws.OPEN) return false;
    if (ws.bufferedAmount > MAX_SOCKET_BACKLOG) {
      // A reconnect receives a fresh snapshot instead of replaying stale queued game states.
      ws.terminate();
      return false;
    }
    ws.send(JSON.stringify(msg), (error) => { if (error) ws.terminate(); });
    return true;
  }

  function broadcast(live: Live) {
    const t = ms();
    const views = new Map<string | number, { view: ReturnType<Room["hostView"]> | ReturnType<Room["playerView"]>; key: string }>();
    for (const c of live.sockets) {
      if (c.ws.readyState !== c.ws.OPEN) continue;
      const id = c.role === "host" ? "host" : c.profile.id;
      let snapshot = views.get(id);
      if (!snapshot) {
        const view = c.role === "host" ? live.room.hostView(t) : live.room.playerView(c.profile.id, t);
        snapshot = { view, key: snapshotKey(view) };
        views.set(id, snapshot);
      }
      if (c.lastState === snapshot.key) continue;
      if (send(c.ws, { t: "state", role: c.role, code: live.code, deckTitle: live.deckTitle, mode: live.room.settings.mode, view: snapshot.view })) {
        c.lastState = snapshot.key;
      }
    }
  }

  function findRoom(code: string) {
    const live = rooms.get(code.trim());
    if (!live) throw new RoomError("room_not_found", "No game has that code. Check the code on the host's screen.");
    return live;
  }

  function attachTo(c: Client, live: Live, role: "host" | "player") {
    if (c.code && c.code !== live.code) detach(c);
    c.code = live.code;
    c.role = role;
    c.lastState = undefined;
    live.sockets.add(c);
    live.idleSince = null;
  }

  function detach(c: Client) {
    const live = c.code ? rooms.get(c.code) : undefined;
    if (!live) return;
    live.sockets.delete(c);
    const stillHere = [...live.sockets].some((o) => o.profile.id === c.profile.id && o.role === "player");
    if (c.role === "player" && !stillHere) live.room.leave(c.profile.id, ms());
    if (live.sockets.size === 0) live.idleSince = ms();
    broadcast(live);
  }

  function handle(c: Client, raw: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    const msg = messageSchema.safeParse(parsed);
    if (!msg.success) return send(c.ws, { t: "error", code: "bad_message", message: "That message didn't make sense." });
    const m = msg.data;
    const t = ms();
    try {
      if (m.t === "host") {
        const live = findRoom(m.code);
        if (live.room.hostId !== c.profile.id) throw new RoomError("not_host", "Only the device that made this game can run it.");
        attachTo(c, live, "host");
        return broadcast(live);
      }
      if (m.t === "join") {
        const live = findRoom(m.code);
        if (live.room.hostId === c.profile.id) throw new RoomError("is_host", "This device is hosting the game, so it can't play in it. Join from another device.");
        live.room.join(c.profile.id, m.nickname, t);
        attachTo(c, live, "player");
        return broadcast(live);
      }
      const live = c.code ? rooms.get(c.code) : undefined;
      if (!live) throw new RoomError("not_in_room", "Join a game first.");
      if (m.t === "answer") {
        if (c.role !== "player") throw new RoomError("not_player", "Only players answer.");
        live.room.answer(c.profile.id, m.given, t);
      } else {
        if (c.role !== "host") throw new RoomError("not_host", "Only the host can do that.");
        if (m.t === "start") live.room.start(t);
        else if (m.t === "pause") live.room.pause(t);
        else if (m.t === "resume") live.room.resume(t);
        else if (m.t === "skip") live.room.skip(t);
        else live.room.end();
      }
      broadcast(live);
    } catch (err) {
      if (!(err instanceof RoomError)) throw err;
      send(c.ws, { t: "error", code: err.code, message: err.message });
    }
  }

  /** Moves every room on whose deadline has passed, and closes rooms left empty too long. */
  function tickAll() {
    const t = ms();
    for (const live of rooms.values()) {
      if (live.room.tick(t)) broadcast(live);
      if (live.idleSince !== null && t - live.idleSince > idleLimitMs) rooms.delete(live.code);
    }
  }

  function profileFor(req: IncomingMessage): ProfileRow | undefined {
    const token = new URL(req.url ?? "/", "http://x").searchParams.get("token");
    if (!token) return undefined;
    return db.prepare("UPDATE profiles SET last_seen_at = ? WHERE token = ? RETURNING *").get(now().toISOString(), token) as ProfileRow | undefined;
  }

  /** Serves `/ws` on the HTTP server; other upgrades (Vite's hot reload) are left alone. */
  function attach(server: Server | SecureServer) {
    // Small LAN messages do not justify WebSocket compression's CPU and memory cost.
    const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });
    const alive = new WeakSet<WebSocket>();
    const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (new URL(req.url ?? "/", "http://x").pathname !== "/ws") return;
      if (!allowedSocketOrigin(req.headers.origin, req.headers.host, joinOrigin)) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      const profile = profileFor(req);
      if (!profile) {
        socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { ws, profile, code: null, role: null };
        alive.add(ws);
        ws.on("pong", () => alive.add(ws));
        ws.on("error", () => ws.terminate());
        ws.on("message", (data) => handle(client, String(data)));
        ws.on("close", () => detach(client));
      });
    };
    server.on("upgrade", onUpgrade);
    const timer = setInterval(tickAll, tickMs);
    timer.unref();
    const heartbeat = setInterval(() => {
      for (const ws of wss.clients) {
        if (ws.readyState !== ws.OPEN) continue;
        if (!alive.has(ws)) { ws.terminate(); continue; }
        alive.delete(ws);
        ws.ping();
      }
    }, HEARTBEAT_MS);
    heartbeat.unref();
    server.on("close", () => {
      clearInterval(timer);
      clearInterval(heartbeat);
      server.off("upgrade", onUpgrade);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    });
  }

  return { hostRoom, attach, tickAll };
}
