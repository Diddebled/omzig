import { describe, expect, test } from "vitest";
import { createControl, memoryStore } from "./control.ts";

const env = { CONTROL_PASSWORD: "hunter22", SESSION_SECRET: "s".repeat(32), AGENT_KEY: "agent-key-123" };

function setup(start = Date.parse("2026-12-02T10:00:00Z")) {
  let now = start;
  const control = createControl({ store: memoryStore(() => now), env, now: () => now });
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await control.handle(
      new Request(`https://ctl.example${path}`, {
        method,
        headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, cookie: res.headers.get("set-cookie") };
  }
  async function login() {
    const res = await call("POST", "/api/login", { password: "hunter22" });
    return { cookie: res.cookie!.split(";")[0]! };
  }
  const agent = (body: unknown, key = "agent-key-123") => call("POST", "/api/agent", body, { authorization: `Bearer ${key}` });
  return { call, login, agent, tick: (ms: number) => (now += ms) };
}

describe("owner login", () => {
  test("the right password signs in for 30 days; the wrong one is refused", async () => {
    const c = setup();
    expect((await c.call("POST", "/api/login", { password: "nope" })).status).toBe(401);
    const ok = await c.call("POST", "/api/login", { password: "hunter22" });
    expect(ok.status).toBe(200);
    expect(ok.cookie).toMatch(/HttpOnly/);
    expect(ok.cookie).toMatch(/Max-Age=2592000/);
  });

  test("five wrong passwords lock login for a minute, even for the right password", async () => {
    const c = setup();
    for (let i = 0; i < 5; i++) await c.call("POST", "/api/login", { password: "nope" });
    const locked = await c.call("POST", "/api/login", { password: "hunter22" });
    expect(locked.status).toBe(429);
    c.tick(61_000);
    expect((await c.call("POST", "/api/login", { password: "hunter22" })).status).toBe(200);
  });

  test("status needs a session, and a forged cookie does not count", async () => {
    const c = setup();
    expect((await c.call("GET", "/api/status")).status).toBe(401);
    expect((await c.call("GET", "/api/status", undefined, { cookie: "omzig_ctl=9999999999999.forged" })).status).toBe(401);
  });

  test("a session expires after 30 days", async () => {
    const c = setup();
    const { cookie } = await c.login();
    c.tick(31 * 24 * 3600 * 1000);
    expect((await c.call("GET", "/api/status", undefined, { cookie })).status).toBe(401);
  });
});

describe("switch and laptop", () => {
  test("the laptop needs its key", async () => {
    const c = setup();
    expect((await c.agent({ running: false, lanUrl: null }, "wrong")).status).toBe(401);
  });

  test("before anyone flips the switch, the laptop is told nothing", async () => {
    const c = setup();
    expect((await c.agent({ running: true, lanUrl: null })).body).toEqual({ wanted: null, flippedAt: null });
  });

  test("flipping the switch reaches the laptop, and its report reaches the page", async () => {
    const c = setup();
    const { cookie } = await c.login();
    expect((await c.call("POST", "/api/switch", { on: true }, { cookie })).status).toBe(200);
    expect((await c.agent({ running: true, lanUrl: "http://10.0.0.5:3000" })).body).toEqual({
      wanted: "on",
      flippedAt: Date.parse("2026-12-02T10:00:00Z"),
    });

    const status = await c.call("GET", "/api/status", undefined, { cookie });
    expect(status.body).toMatchObject({ wanted: "on", laptopOnline: true, running: true, lanUrl: "http://10.0.0.5:3000" });
    expect(status.body.qrSvg).toContain("<svg");
  });

  test("the laptop counts as asleep when it hasn't checked in for 20 seconds", async () => {
    const c = setup();
    const { cookie } = await c.login();
    await c.agent({ running: true, lanUrl: "http://10.0.0.5:3000" });
    c.tick(21_000);
    const status = await c.call("GET", "/api/status", undefined, { cookie });
    expect(status.body).toMatchObject({ laptopOnline: false, running: true });
    expect(status.body.lastSeenAt).toBe("2026-12-02T10:00:00.000Z");
  });

  test("an idle auto-off flips the switch to off", async () => {
    const c = setup();
    const { cookie } = await c.login();
    await c.call("POST", "/api/switch", { on: true }, { cookie });
    expect((await c.agent({ running: false, lanUrl: null, autoOff: true })).body).toMatchObject({ wanted: "off" });
    expect((await c.call("GET", "/api/status", undefined, { cookie })).body).toMatchObject({ wanted: "off", autoOffAt: "2026-12-02T10:00:00.000Z" });
  });

  test("flipping the switch clears the auto-off note", async () => {
    const c = setup();
    const { cookie } = await c.login();
    await c.call("POST", "/api/switch", { on: true }, { cookie });
    await c.agent({ running: false, lanUrl: null, autoOff: true });
    const flipped = await c.call("POST", "/api/switch", { on: false }, { cookie });
    expect(flipped.body).toMatchObject({ wanted: "off", autoOffAt: null });
  });

  test("each flip is a new command the laptop can tell apart, even off after off", async () => {
    const c = setup();
    const { cookie } = await c.login();
    await c.call("POST", "/api/switch", { on: false }, { cookie });
    c.tick(1000);
    const again = await c.call("POST", "/api/switch", { on: false }, { cookie });
    expect(again.body.flippedAt).toBe("2026-12-02T10:00:01.000Z");
    expect((await c.agent({ running: true, lanUrl: null })).body).toEqual({ wanted: "off", flippedAt: Date.parse("2026-12-02T10:00:01Z") });
  });
});
