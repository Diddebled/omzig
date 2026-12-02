import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Db = DatabaseSync;

/**
 * Each entry runs once, in order, and bumps `PRAGMA user_version`.
 * Append new migrations; never edit a shipped one.
 */
const migrations: string[] = [
  `
  CREATE TABLE profiles (
    id INTEGER PRIMARY KEY,
    token TEXT UNIQUE,
    nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,
    recovery_code TEXT UNIQUE,
    xp INTEGER NOT NULL DEFAULT 0,
    streak INTEGER NOT NULL DEFAULT 0,
    last_study_day TEXT,
    ai_blocked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );

  CREATE TABLE friendships (
    requester_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    addressee_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at TEXT NOT NULL,
    PRIMARY KEY (requester_id, addressee_id)
  );

  CREATE TABLE decks (
    id INTEGER PRIMARY KEY,
    owner_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    source_label TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'friends', 'everyone')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE deck_shares (
    deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    PRIMARY KEY (deck_id, profile_id)
  );

  CREATE TABLE questions (
    id INTEGER PRIMARY KEY,
    deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('mcq', 'true_false', 'fill', 'short')),
    prompt TEXT NOT NULL,
    choices TEXT NOT NULL DEFAULT '[]',
    answer TEXT NOT NULL,
    accepted_answers TEXT NOT NULL DEFAULT '[]',
    explanation TEXT NOT NULL DEFAULT '',
    source_quote TEXT NOT NULL DEFAULT '',
    flagged INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX questions_deck ON questions(deck_id, position);

  CREATE TABLE cards (
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    due TEXT NOT NULL,
    fsrs TEXT NOT NULL,
    introduced_day TEXT NOT NULL,
    PRIMARY KEY (profile_id, question_id)
  );
  CREATE INDEX cards_due ON cards(profile_id, due);

  CREATE TABLE reviews (
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('review', 'quiz')),
    correct INTEGER NOT NULL,
    xp INTEGER NOT NULL,
    day TEXT NOT NULL,
    answered_at TEXT NOT NULL
  );
  CREATE INDEX reviews_profile_day ON reviews(profile_id, day);

  CREATE TABLE ai_calls (
    id INTEGER PRIMARY KEY,
    day TEXT NOT NULL,
    profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
    ip TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('generate', 'grade', 'explain')),
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX ai_calls_day ON ai_calls(day, action);

  CREATE TABLE ai_limit_resets (
    day TEXT NOT NULL,
    profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    reset_at TEXT NOT NULL,
    PRIMARY KEY (day, profile_id)
  );

  CREATE TABLE admin_sessions (
    token TEXT PRIMARY KEY,
    expires_at TEXT NOT NULL
  );
  `,
  // The card as it was before a review answer, so "I was right" can put it back.
  `ALTER TABLE reviews ADD COLUMN card_before TEXT;`,
];

export function openDb(path: string): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = user_version; v < migrations.length; v++) {
    db.exec("BEGIN");
    db.exec(migrations[v]!);
    db.exec(`PRAGMA user_version = ${v + 1}`);
    db.exec("COMMIT");
  }
  return db;
}
