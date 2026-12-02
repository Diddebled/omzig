import { randomBytes, randomInt } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import type { Db } from "./db.ts";
import { currentStreak } from "../shared/game.ts";
import { HttpError } from "./http.ts";
import { localDay } from "./time.ts";

export type ProfileRow = {
  id: number;
  token: string | null;
  nickname: string;
  recovery_code: string | null;
  xp: number;
  streak: number;
  last_study_day: string | null;
  ai_blocked: number;
  created_at: string;
  last_seen_at: string;
};

export const nicknameSchema = z
  .string()
  .trim()
  .min(2, "Nickname needs at least 2 characters")
  .max(16, "Nickname can be at most 16 characters")
  .regex(/^[\p{L}\p{N} _.-]+$/u, "Use letters, numbers, spaces, dots, dashes or underscores");

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newRecoveryCode(): string {
  const pick = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  return `${pick()}-${pick()}`;
}

function newToken(): string {
  return randomBytes(24).toString("base64url");
}

export function profileView(row: ProfileRow, now: Date) {
  return {
    id: row.id,
    nickname: row.nickname,
    xp: row.xp,
    streak: currentStreak({ streak: row.streak, lastStudyDay: row.last_study_day }, localDay(now)),
    lastStudyDay: row.last_study_day,
    recoveryCode: row.recovery_code,
  };
}

function nicknameTaken(db: Db, nickname: string, exceptId?: number): boolean {
  const row = db.prepare("SELECT id FROM profiles WHERE nickname = ? COLLATE NOCASE").get(nickname) as { id: number } | undefined;
  return row !== undefined && row.id !== exceptId;
}

export function createProfile(db: Db, nickname: string, now: Date): ProfileRow {
  if (nicknameTaken(db, nickname)) throw new HttpError(409, "nickname_taken", `"${nickname}" is taken. Pick another nickname.`);
  const stamp = now.toISOString();
  let code = newRecoveryCode();
  while (db.prepare("SELECT 1 FROM profiles WHERE recovery_code = ?").get(code)) code = newRecoveryCode();
  return db
    .prepare(
      `INSERT INTO profiles (token, nickname, recovery_code, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?) RETURNING *`,
    )
    .get(newToken(), nickname, code, stamp, stamp) as ProfileRow;
}

export function renameProfile(db: Db, id: number, nickname: string): ProfileRow {
  if (nicknameTaken(db, nickname, id)) throw new HttpError(409, "nickname_taken", `"${nickname}" is taken. Pick another nickname.`);
  return db.prepare("UPDATE profiles SET nickname = ? WHERE id = ? RETURNING *").get(nickname, id) as ProfileRow;
}

export function findByRecoveryCode(db: Db, code: string): ProfileRow | undefined {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (normalized.length !== 8) return undefined;
  const formatted = `${normalized.slice(0, 4)}-${normalized.slice(4)}`;
  return db.prepare("SELECT * FROM profiles WHERE recovery_code = ?").get(formatted) as ProfileRow | undefined;
}

declare global {
  namespace Express {
    interface Request {
      profile?: ProfileRow;
    }
  }
}

/** Loads the profile named by the `x-omzig-token` header, if any. */
export function loadProfile(db: Db, now: () => Date) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = req.get("x-omzig-token");
    if (token) {
      const row = db
        .prepare("UPDATE profiles SET last_seen_at = ? WHERE token = ? RETURNING *")
        .get(now().toISOString(), token) as ProfileRow | undefined;
      if (row) req.profile = row;
    }
    next();
  };
}

export function requireProfile(req: Request): ProfileRow {
  if (!req.profile) throw new HttpError(401, "no_profile", "This device has no profile yet. Pick a nickname first.");
  return req.profile;
}
