import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import type { AiAction, AiConfig } from "./ai.ts";
import { aiSpendToday } from "./ai-limits.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./http.ts";
import { localDay } from "./time.ts";

/**
 * The admin: whoever knows ADMIN_PASSWORD. Logging in on a device gives it a 30-day session
 * token, sent in the x-omzig-admin header. Five wrong tries lock login for a minute.
 */

const SESSION_MS = 30 * 86_400_000;
const MAX_TRIES = 5;
const LOCK_MS = 60_000;

const digest = (s: string) => createHash("sha256").update(s).digest();

export function adminAuth(db: Db, password: string | undefined, now: () => Date) {
  const available = Boolean(password);
  let wrongTries = 0;
  let lockedUntil = 0;

  function login(given: string) {
    if (!password) throw new HttpError(404, "admin_off", "There's no admin on this Omzig. Set ADMIN_PASSWORD in .env to turn it on.");
    const at = now().getTime();
    if (at < lockedUntil) throw new HttpError(429, "admin_locked", "Too many wrong tries. Wait a minute, then try again.");
    if (!timingSafeEqual(digest(given), digest(password))) {
      wrongTries += 1;
      if (wrongTries >= MAX_TRIES) {
        wrongTries = 0;
        lockedUntil = at + LOCK_MS;
      }
      throw new HttpError(401, "wrong_password", "That's not the admin password.");
    }
    wrongTries = 0;
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(at + SESSION_MS).toISOString();
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").run(now().toISOString());
    db.prepare("INSERT INTO admin_sessions (token, expires_at) VALUES (?, ?)").run(token, expiresAt);
    return { token, expiresAt };
  }

  /** Whether this request carries a live admin session. */
  function isAdmin(req: Request): boolean {
    const token = req.get("x-omzig-admin");
    if (!available || !token) return false;
    return Boolean(db.prepare("SELECT 1 FROM admin_sessions WHERE token = ? AND expires_at > ?").get(token, now().toISOString()));
  }

  function requireAdmin(req: Request) {
    if (!isAdmin(req)) throw new HttpError(401, "not_admin", "Log in as admin first.");
  }

  function logout(req: Request) {
    db.prepare("DELETE FROM admin_sessions WHERE token = ?").run(req.get("x-omzig-admin") ?? "");
  }

  return { available, login, isAdmin, requireAdmin, logout };
}

/** Everything on the admin page. Typed answers are never stored, so none show here. */
export function adminView(db: Db, config: AiConfig, now: Date) {
  const day = localDay(now);
  const decks = db
    .prepare(
      `SELECT d.id, d.title, p.nickname AS owner, d.visibility, (SELECT COUNT(*) FROM questions q WHERE q.deck_id = d.id) AS questions
       FROM decks d JOIN profiles p ON p.id = d.owner_id ORDER BY d.created_at DESC, d.id DESC`,
    )
    .all();
  function deviceRow(r: Record<string, string | number>) {
    // Calls this device made today since its last reset, by action, against the daily caps.
    const counts = db
      .prepare(
        `SELECT action, COUNT(*) AS n FROM ai_calls
         WHERE day = ? AND profile_id = ? AND created_at > COALESCE((SELECT reset_at FROM ai_limit_resets WHERE day = ? AND profile_id = ?), '')
         GROUP BY action`,
      )
      .all(day, Number(r.id), day, Number(r.id)) as Array<{ action: AiAction; n: number }>;
    const limitReached = counts.some((c) => c.n >= config.caps[c.action]);
    return {
      id: r.id,
      nickname: r.nickname,
      xp: r.xp,
      streak: r.streak,
      lastSeenAt: r.last_seen_at,
      recoveryCode: r.recovery_code,
      aiBlocked: Boolean(r.ai_blocked),
      aiToday: { calls: r.calls, inputTokens: r.input, outputTokens: r.output, limitReached },
    };
  }

  const devices = (
    db
      .prepare(
        `SELECT p.id, p.nickname, p.xp, p.streak, p.last_seen_at, p.recovery_code, p.ai_blocked,
           COUNT(c.id) AS calls, COALESCE(SUM(c.input_tokens), 0) AS input, COALESCE(SUM(c.output_tokens), 0) AS output
         FROM profiles p LEFT JOIN ai_calls c ON c.profile_id = p.id AND c.day = ?
         GROUP BY p.id ORDER BY p.last_seen_at DESC`,
      )
      .all(day) as Array<Record<string, string | number>>
  ).map(deviceRow);
  return { decks, devices, aiToday: aiSpendToday(db, config, now) };
}

function requireDevice(db: Db, id: number) {
  if (!db.prepare("SELECT 1 FROM profiles WHERE id = ?").get(id)) throw new HttpError(404, "device_not_found", "That device doesn't exist.");
}

/** Restarts a device's AI count for today. */
export function resetAiLimit(db: Db, profileId: number, now: Date) {
  requireDevice(db, profileId);
  db.prepare(
    "INSERT INTO ai_limit_resets (day, profile_id, reset_at) VALUES (?, ?, ?) ON CONFLICT (day, profile_id) DO UPDATE SET reset_at = excluded.reset_at",
  ).run(localDay(now), profileId, now.toISOString());
}

export function blockAi(db: Db, profileId: number, blocked: boolean) {
  requireDevice(db, profileId);
  db.prepare("UPDATE profiles SET ai_blocked = ? WHERE id = ?").run(blocked ? 1 : 0, profileId);
}
