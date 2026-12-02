import { describe, expect, test } from "vitest";
import { readAiConfig } from "./ai.ts";
import { aiSpendToday, checkAiAllowed, recordAiCall, type AiCaller } from "./ai-limits.ts";
import { openDb } from "./db.ts";

const config = readAiConfig({ AI_API_KEY: "k", AI_DAILY_GRADE: "3", AI_PRICE_INPUT_PER_M: "0.30", AI_PRICE_OUTPUT_PER_M: "1.20" });
const usage = { inputTokens: 1000, outputTokens: 500 };

function setup() {
  const db = openDb(":memory:");
  const profile = (nickname: string) =>
    (db.prepare("INSERT INTO profiles (nickname, created_at, last_seen_at) VALUES (?, '', '') RETURNING id").get(nickname) as { id: number }).id;
  const paul: AiCaller = { profileId: profile("Paul"), ip: "192.168.1.20", admin: false };
  const alex: AiCaller = { profileId: profile("Alex"), ip: "192.168.1.30", admin: false };
  return { db, paul, alex };
}

const noon = new Date(2026, 11, 2, 12);
const allowed = (fn: () => void) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as { code: string }).code;
  }
};

describe("AI daily caps", () => {
  test("allow calls under the cap and block at it, with the reset message", () => {
    const { db, paul } = setup();
    for (let i = 0; i < 3; i++) {
      expect(allowed(() => checkAiAllowed(db, config, paul, "grade", noon))).toBe("ok");
      recordAiCall(db, paul, "grade", usage, noon);
    }
    let err: unknown;
    try {
      checkAiAllowed(db, config, paul, "grade", noon);
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ status: 429, code: "ai_limit", message: "Daily limit reached on this device, resets at midnight." });
    // Other actions have their own caps.
    expect(allowed(() => checkAiAllowed(db, config, paul, "explain", noon))).toBe("ok");
  });

  test("count by IP too, so a second profile on the same device is blocked", () => {
    const { db, paul, alex } = setup();
    for (let i = 0; i < 3; i++) recordAiCall(db, paul, "grade", usage, noon);
    expect(allowed(() => checkAiAllowed(db, config, { ...alex, ip: paul.ip }, "grade", noon))).toBe("ai_limit");
    expect(allowed(() => checkAiAllowed(db, config, alex, "grade", noon))).toBe("ok");
  });

  test("reset at local midnight", () => {
    const { db, paul } = setup();
    for (let i = 0; i < 3; i++) recordAiCall(db, paul, "grade", usage, new Date(2026, 11, 2, 23, 59));
    expect(allowed(() => checkAiAllowed(db, config, paul, "grade", new Date(2026, 11, 2, 23, 59, 30)))).toBe("ai_limit");
    expect(allowed(() => checkAiAllowed(db, config, paul, "grade", new Date(2026, 11, 3, 0, 0, 1)))).toBe("ok");
  });

  test("an admin reset clears today's count for that device", () => {
    const { db, paul } = setup();
    for (let i = 0; i < 3; i++) recordAiCall(db, paul, "grade", usage, new Date(2026, 11, 2, 9));
    db.prepare("INSERT INTO ai_limit_resets (day, profile_id, reset_at) VALUES ('2026-12-02', ?, ?)").run(paul.profileId, new Date(2026, 11, 2, 10).toISOString());
    expect(allowed(() => checkAiAllowed(db, config, paul, "grade", noon))).toBe("ok");
  });

  test("admins skip the caps", () => {
    const { db, paul } = setup();
    for (let i = 0; i < 5; i++) recordAiCall(db, paul, "grade", usage, noon);
    expect(allowed(() => checkAiAllowed(db, config, { ...paul, admin: true }, "grade", noon))).toBe("ok");
  });

  test("a device blocked by the admin can't use AI", () => {
    const { db, paul } = setup();
    db.prepare("UPDATE profiles SET ai_blocked = 1 WHERE id = ?").run(paul.profileId);
    expect(allowed(() => checkAiAllowed(db, config, paul, "grade", noon))).toBe("ai_blocked");
  });

  test("with ALLOW_LAN_AI=false only the host computer may use AI", () => {
    const { db, paul } = setup();
    const lanOff = { ...config, allowLan: false };
    expect(allowed(() => checkAiAllowed(db, lanOff, paul, "grade", noon))).toBe("ai_lan_off");
    for (const ip of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      expect(allowed(() => checkAiAllowed(db, lanOff, { ...paul, ip }, "grade", noon))).toBe("ok");
    }
    expect(config.allowLan).toBe(true);
  });

  test("record tokens and estimate today's spend from the configured prices", () => {
    const { db, paul, alex } = setup();
    recordAiCall(db, paul, "generate", { inputTokens: 1_000_000, outputTokens: 100_000 }, noon);
    recordAiCall(db, alex, "grade", { inputTokens: 500_000, outputTokens: 0 }, noon);
    recordAiCall(db, alex, "grade", { inputTokens: 9_000_000, outputTokens: 0 }, new Date(2026, 11, 1, 12));
    expect(aiSpendToday(db, config, noon)).toEqual({ calls: 2, inputTokens: 1_500_000, outputTokens: 100_000, usd: 0.57 });
  });
});
