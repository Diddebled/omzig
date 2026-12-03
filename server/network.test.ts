import { describe, expect, test } from "vitest";
import { allowedSocketOrigin, publicOrigin, snapshotKey, tlsOptions } from "./network.ts";
import { startApi } from "./test/harness.ts";
import { WebSocket } from "ws";

describe("network transport", () => {
  test("TLS defaults to disabled and rejects a partial configuration", () => {
    expect(tlsOptions({})).toBeUndefined();
    expect(() => tlsOptions({ OMZIG_TLS_CERT: "cert.pem" })).toThrow(/both/);
    expect(() => tlsOptions({ OMZIG_TLS_KEY: "key.pem" })).toThrow(/both/);
  });
  test("join origins cannot contain paths, query strings or credentials", () => {
    expect(publicOrigin({ OMZIG_PUBLIC_ORIGIN: "https://study.example/" })).toBe("https://study.example");
    for (const value of ["ftp://study.example", "https://study.example/a", "https://study.example/?x=1", "https://a:b@study.example"]) {
      expect(() => publicOrigin({ OMZIG_PUBLIC_ORIGIN: value })).toThrow();
    }
  });
  test("same-origin browsers and the configured proxy origin are allowed", () => {
    expect(allowedSocketOrigin("http://192.168.1.2:3000", "192.168.1.2:3000")).toBe(true);
    expect(allowedSocketOrigin("https://study.example", "127.0.0.1:3000", "https://study.example")).toBe(true);
    expect(allowedSocketOrigin("https://other.example", "study.example")).toBe(false);
    expect(allowedSocketOrigin("null", "study.example")).toBe(false);
    expect(allowedSocketOrigin(undefined, "study.example")).toBe(true);
  });
  test("only elapsed time is omitted from snapshot comparisons", () => {
    const view = { phase: "question", paused: false, endsIn: 20_000, answered: false };
    expect(snapshotKey(view)).toBe(snapshotKey({ ...view, endsIn: 19_000 }));
    expect(snapshotKey(view)).not.toBe(snapshotKey({ ...view, answered: true }));
    expect(snapshotKey(view)).not.toBe(snapshotKey({ ...view, paused: true }));
    expect(snapshotKey({ ...view, paused: true })).not.toBe(snapshotKey({ ...view, paused: true, endsIn: 19_000 }));
  });
  test("private API responses are never cacheable and QR origin is returned", async () => {
    const api = await startApi({ env: { OMZIG_PUBLIC_ORIGIN: "https://study.example" } });
    const token = await api.join("Learner");
    const response = await fetch(api.base + "/api/me", { headers: { "x-omzig-token": token } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await api.call("GET", "/api/lan")).body.publicOrigin).toBe("https://study.example");
  });
  test("rejects a foreign browser origin even with a valid profile token", async () => {
    const api = await startApi();
    const token = await api.join("Learner");
    const socket = new WebSocket(api.base.replace("http", "ws") + "/ws?token=" + token, { origin: "https://other.example" });
    await expect(new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    })).rejects.toThrow(/403/);
  });
});
