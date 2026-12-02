import { describe, expect, test } from "vitest";
import { startApi } from "./test/harness.ts";

describe("profiles", () => {
  test("a new device picks a nickname and gets a token and recovery code", async () => {
    const api = await startApi();
    const created = await api.call("POST", "/api/profiles", { nickname: "Paul" });
    expect(created.status).toBe(201);
    expect(created.body.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);

    const me = await api.call("GET", "/api/me", undefined, created.body.token);
    expect(me.status).toBe(200);
    expect(me.body.nickname).toBe("Paul");
    expect(me.body.recoveryCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(me.body.xp).toBe(0);
    expect(me.body.streak).toBe(0);
  });
});

describe("nicknames", () => {
  test("are unique regardless of case", async () => {
    const api = await startApi();
    await api.join("Alex");
    const dup = await api.call("POST", "/api/profiles", { nickname: "alex" });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("nickname_taken");
  });

  test("must be 2 to 16 characters", async () => {
    const api = await startApi();
    expect((await api.call("POST", "/api/profiles", { nickname: "A" })).status).toBe(400);
    expect((await api.call("POST", "/api/profiles", { nickname: "A".repeat(17) })).status).toBe(400);
    expect((await api.call("POST", "/api/profiles", { nickname: "  Jo  " })).status).toBe(201);
  });

  test("can be changed, but not to someone else's", async () => {
    const api = await startApi();
    const token = await api.join("Sam");
    await api.join("Kim");
    expect((await api.call("PATCH", "/api/me", { nickname: "Kim" }, token)).status).toBe(409);
    const renamed = await api.call("PATCH", "/api/me", { nickname: "Samwise" }, token);
    expect(renamed.body.nickname).toBe("Samwise");
    expect((await api.call("GET", "/api/me", undefined, token)).body.nickname).toBe("Samwise");
  });
});

describe("recovery codes", () => {
  test("restore the same profile in another browser, typed loosely", async () => {
    const api = await startApi();
    const token = await api.join("Paul");
    const { recoveryCode } = (await api.call("GET", "/api/me", undefined, token)).body;
    const loose = recoveryCode.toLowerCase().replace("-", " ");
    const restored = await api.call("POST", "/api/profiles/restore", { code: loose });
    expect(restored.status).toBe(200);
    expect(restored.body.token).toBe(token);
    expect(restored.body.profile.nickname).toBe("Paul");
  });

  test("an unknown code is a 404", async () => {
    const api = await startApi();
    const res = await api.call("POST", "/api/profiles/restore", { code: "AAAA-AAAA" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("unknown_code");
  });
});

test("a device without a token has no profile", async () => {
  const api = await startApi();
  const res = await api.call("GET", "/api/me", undefined, "not-a-real-token");
  expect(res.status).toBe(401);
  expect(res.body.error.code).toBe("no_profile");
});
