import { createEmptyCard, fsrs, Rating, type CardInput } from "ts-fsrs";
import type { Db } from "./db.ts";
import { accessDeck, questionView, VISIBLE_TO_ME, type QuestionRow, type QuestionView } from "./decks.ts";
import { localDay } from "./time.ts";

/** New cards a profile may start per local day. */
export const NEW_CARDS_PER_DAY = 20;

const scheduler = fsrs({ enable_fuzz: false });

/**
 * Schedules a card after a review answer: wrong is Again, right is Good.
 * A question reviewed for the first time becomes a card, counted against today's new cards.
 * Returns when the card is next due (ISO time). Call inside the answer's transaction.
 */
/** Schedules the card after an answer. Returns when it's due, and the card as it was before (null if new). */
export function scheduleCard(db: Db, profileId: number, questionId: number, correct: boolean, now: Date): { due: string; before: string | null } {
  const row = db.prepare("SELECT fsrs FROM cards WHERE profile_id = ? AND question_id = ?").get(profileId, questionId) as
    | { fsrs: string }
    | undefined;
  const card: CardInput = row ? JSON.parse(row.fsrs) : createEmptyCard(now);
  const next = scheduler.next(card, now, correct ? Rating.Good : Rating.Again).card;
  const due = next.due.toISOString();
  db.prepare(
    `INSERT INTO cards (profile_id, question_id, due, fsrs, introduced_day) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (profile_id, question_id) DO UPDATE SET due = excluded.due, fsrs = excluded.fsrs`,
  ).run(profileId, questionId, due, JSON.stringify(next), localDay(now));
  return { due, before: row?.fsrs ?? null };
}

/** Puts a card back as `scheduleCard` found it. */
export function restoreCard(db: Db, profileId: number, questionId: number, before: string | null) {
  if (before === null) {
    db.prepare("DELETE FROM cards WHERE profile_id = ? AND question_id = ?").run(profileId, questionId);
  } else {
    db.prepare("UPDATE cards SET fsrs = ?, due = ? WHERE profile_id = ? AND question_id = ?").run(before, JSON.parse(before).due, profileId, questionId);
  }
}

/** Studyable questions: unflagged, in a deck the profile can see, optionally one deck. */
const STUDYABLE = `q.flagged = 0 AND ${VISIBLE_TO_ME} AND (:deck IS NULL OR d.id = :deck)`;

export function dueCount(db: Db, profileId: number, now: Date): number {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM cards c JOIN questions q ON q.id = c.question_id JOIN decks d ON d.id = q.deck_id
         WHERE c.profile_id = :me AND c.due <= :now AND ${STUDYABLE}`,
      )
      .get({ me: profileId, now: now.toISOString(), deck: null }) as { n: number }
  ).n;
}

export type ReviewSession = {
  deck: { id: number; title: string } | null;
  questions: QuestionView[];
  dueCount: number;
  newCount: number;
  /** When the soonest card that isn't due yet comes back (ISO time), or null. */
  nextDue: string | null;
};

/** Due cards, oldest first, then up to today's remaining new cards in deck order. */
export function reviewSession(db: Db, profileId: number, now: Date, deckId?: number): ReviewSession {
  const deck = deckId === undefined ? null : accessDeck(db, { id: profileId }, deckId).row;
  const params = { me: profileId, now: now.toISOString(), deck: deckId ?? null };
  const due = db
    .prepare(
      `SELECT q.* FROM cards c JOIN questions q ON q.id = c.question_id JOIN decks d ON d.id = q.deck_id
       WHERE c.profile_id = :me AND c.due <= :now AND ${STUDYABLE}
       ORDER BY c.due, q.id`,
    )
    .all(params) as QuestionRow[];
  const { started } = db
    .prepare("SELECT COUNT(*) AS started FROM cards WHERE profile_id = ? AND introduced_day = ?")
    .get(profileId, localDay(now)) as { started: number };
  const fresh = db
    .prepare(
      `SELECT q.* FROM questions q JOIN decks d ON d.id = q.deck_id
       WHERE ${STUDYABLE} AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.profile_id = :me AND c.question_id = q.id)
       ORDER BY d.created_at, d.id, q.position
       LIMIT :limit`,
    )
    .all({ me: profileId, deck: deckId ?? null, limit: Math.max(0, NEW_CARDS_PER_DAY - started) }) as QuestionRow[];
  const later = db
    .prepare(
      `SELECT MIN(c.due) AS next FROM cards c JOIN questions q ON q.id = c.question_id JOIN decks d ON d.id = q.deck_id
       WHERE c.profile_id = :me AND c.due > :now AND ${STUDYABLE}`,
    )
    .get(params) as { next: string | null };
  return {
    deck: deck && { id: deck.id, title: deck.title },
    questions: [...due, ...fresh].map(questionView),
    dueCount: due.length,
    newCount: fresh.length,
    nextDue: later.next,
  };
}
