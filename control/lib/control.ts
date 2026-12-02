import { createHmac, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

/** The few Redis commands the control page needs. */
export interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  /** Increments a counter and starts its expiry on the first increment. */
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export type ControlEnv = { CONTROL_PASSWORD: string; SESSION_SECRET: string; AGENT_KEY: string };

type Report = { running: boolean; lanUrl: string | null; seenAt: number };

const COOKIE = "omzig_ctl";
const SESSION_DAYS = 30;
const MAX_TRIES = 5;
const LOCK_SECONDS = 60;
const ONLINE_WINDOW_MS = 20_000;
const KEYS = { wanted: "ctl:wanted", report: "ctl:report", fails: "ctl:fails", autoOff: "ctl:auto-off", flippedAt: "ctl:flipped-at" };

export function createControl({ store, env, now }: { store: Store; env: ControlEnv; now: () => number }) {
  const sign = (value: string) => createHmac("sha256", env.SESSION_SECRET).update(value).digest("base64url");

  function same(a: string, b: string) {
    const ha = createHmac("sha256", "cmp").update(a).digest();
    const hb = createHmac("sha256", "cmp").update(b).digest();
    return timingSafeEqual(ha, hb);
  }

  function hasSession(request: Request) {
    const cookie = request.headers.get("cookie") ?? "";
    const value = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!value) return false;
    const [exp, mac] = value.split(".");
    if (!exp || !mac || !same(mac, sign(exp))) return false;
    return Number(exp) > now();
  }

  async function login(request: Request) {
    const fails = Number((await store.get(KEYS.fails)) ?? 0);
    if (fails >= MAX_TRIES) return json(429, { error: "Too many wrong tries. Wait a minute and try again." });
    const { password } = (await readJson(request)) as { password?: unknown };
    if (typeof password !== "string" || !same(password, env.CONTROL_PASSWORD)) {
      await store.incr(KEYS.fails, LOCK_SECONDS);
      return json(401, { error: "That password isn't right." });
    }
    const maxAge = SESSION_DAYS * 24 * 3600;
    const exp = String(now() + maxAge * 1000);
    return json(200, { ok: true }, {
      "set-cookie": `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`,
    });
  }

  async function status() {
    const wanted = await store.get(KEYS.wanted);
    const raw = await store.get(KEYS.report);
    const report = raw ? (JSON.parse(raw) as Report) : null;
    const autoOff = await store.get(KEYS.autoOff);
    const flippedAt = await store.get(KEYS.flippedAt);
    const lanUrl = report?.lanUrl ?? null;
    return json(200, {
      wanted,
      laptopOnline: report ? now() - report.seenAt <= ONLINE_WINDOW_MS : false,
      lastSeenAt: report ? new Date(report.seenAt).toISOString() : null,
      running: report?.running ?? false,
      lanUrl,
      qrSvg: lanUrl ? await QRCode.toString(lanUrl, { type: "svg", margin: 1 }) : null,
      autoOffAt: autoOff || null,
      flippedAt: flippedAt ? new Date(Number(flippedAt)).toISOString() : null,
    });
  }

  async function agent(request: Request) {
    const auth = request.headers.get("authorization") ?? "";
    if (!same(auth, `Bearer ${env.AGENT_KEY}`)) return json(401, { error: "Bad agent key" });
    const body = (await readJson(request)) as { running?: unknown; lanUrl?: unknown; autoOff?: unknown };
    const report: Report = {
      running: body.running === true,
      lanUrl: typeof body.lanUrl === "string" ? body.lanUrl : null,
      seenAt: now(),
    };
    await store.set(KEYS.report, JSON.stringify(report));
    if (body.autoOff === true) {
      await store.set(KEYS.wanted, "off");
      await store.set(KEYS.autoOff, new Date(now()).toISOString());
    }
    // flippedAt tells each flip apart, so the laptop acts on a new Off once instead of
    // stopping every server it sees while the switch reads off.
    const flippedAt = await store.get(KEYS.flippedAt);
    return json(200, { wanted: await store.get(KEYS.wanted), flippedAt: flippedAt ? Number(flippedAt) : null });
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.searchParams.get("path") ?? url.pathname.replace(/^\/api\/?/, "");
    const route = `${request.method} ${path.replace(/^\/+|\/+$/g, "")}`;
    try {
      switch (route) {
        case "POST login":
          return await login(request);
        case "POST logout":
          return json(200, { ok: true }, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
        case "POST agent":
          return await agent(request);
      }
      if (!hasSession(request)) return json(401, { error: "Sign in first." });
      switch (route) {
        case "GET status":
          return await status();
        case "POST switch": {
          const { on } = (await readJson(request)) as { on?: unknown };
          if (typeof on !== "boolean") return json(400, { error: "Send {on: true|false}." });
          await store.set(KEYS.wanted, on ? "on" : "off");
          await store.set(KEYS.flippedAt, String(now()));
          await store.set(KEYS.autoOff, ""); // the note only describes the latest stop
          return await status();
        }
      }
      return json(404, { error: "Not found" });
    } catch (err) {
      console.error(err);
      return json(500, { error: "Something went wrong on the control server." });
    }
  }

  return { handle };
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = await request.json();
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

/** In-memory store with expiry, for tests. */
export function memoryStore(now: () => number): Store {
  const data = new Map<string, { value: string; expires: number }>();
  const live = (key: string) => {
    const entry = data.get(key);
    if (entry && entry.expires <= now()) data.delete(key);
    return data.get(key);
  };
  return {
    async get(key) {
      return live(key)?.value ?? null;
    },
    async set(key, value) {
      data.set(key, { value, expires: Infinity });
    },
    async incr(key, ttlSeconds) {
      const entry = live(key);
      const next = Number(entry?.value ?? 0) + 1;
      data.set(key, { value: String(next), expires: entry?.expires ?? now() + ttlSeconds * 1000 });
      return next;
    },
  };
}

/** Upstash Redis over its REST API, using the env vars the Vercel integration sets. */
export function upstashStore(url: string, token: string): Store {
  async function run(...command: Array<string | number>) {
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(command),
    });
    if (!res.ok) throw new Error(`Upstash ${command[0]} failed: ${res.status}`);
    return ((await res.json()) as { result: unknown }).result;
  }
  return {
    async get(key) {
      return (await run("GET", key)) as string | null;
    },
    async set(key, value) {
      await run("SET", key, value);
    },
    async incr(key, ttlSeconds) {
      const n = (await run("INCR", key)) as number;
      if (n === 1) await run("EXPIRE", key, ttlSeconds);
      return n;
    },
  };
}
