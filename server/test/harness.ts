import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { afterEach } from "vitest";
import { createApp, type AppOptions } from "../app.ts";
import { openDb } from "../db.ts";

const closers: Array<() => void> = [];
afterEach(() => {
  while (closers.length) closers.pop()!();
});

/** Starts the API on a random port with an in-memory database. */
export async function startApi(options: Partial<AppOptions> = {}) {
  const db = options.db ?? openDb(":memory:");
  const app = createApp({ db, env: {}, now: () => new Date(), ...options });
  const server = createServer(app);
  app.live.attach(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, body?: unknown, token?: string, adminToken?: string) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (token) headers["x-omzig-token"] = token;
    if (adminToken) headers["x-omzig-admin"] = adminToken;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  /** Creates a profile and returns its token. */
  async function join(nickname: string) {
    const res = await call("POST", "/api/profiles", { nickname });
    if (res.status !== 201) throw new Error(`join failed: ${JSON.stringify(res.body)}`);
    return res.body.token as string;
  }

  return { db, app, base, call, join };
}
