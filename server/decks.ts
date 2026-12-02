import type { QuestionDraft } from "../shared/question.ts";
import type { Db } from "./db.ts";
import { HttpError } from "./http.ts";

export type Visibility = "private" | "friends" | "everyone";

export type NewDeck = {
  title: string;
  sourceLabel: string;
  visibility: Visibility;
  questions: QuestionDraft[];
};

export function insertDeck(db: Db, ownerId: number, deck: NewDeck, now: Date): number {
  db.exec("BEGIN");
  try {
    const { id } = db
      .prepare("INSERT INTO decks (owner_id, title, source_label, visibility, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .get(ownerId, deck.title, deck.sourceLabel, deck.visibility, now.toISOString()) as { id: number };
    const insert = db.prepare(
      `INSERT INTO questions (deck_id, position, type, prompt, choices, answer, accepted_answers, explanation, source_quote)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    deck.questions.forEach((q, i) => {
      const choices = q.type === "true_false" ? ["True", "False"] : q.choices;
      insert.run(id, i, q.type, q.prompt, JSON.stringify(choices), q.answer, JSON.stringify(q.accepted_answers), q.explanation, q.source_quote);
    });
    db.exec("COMMIT");
    return id;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export type DeckSummary = {
  id: number;
  title: string;
  sourceLabel: string;
  visibility: Visibility;
  owner: string;
  mine: boolean;
  questionCount: number;
  createdAt: string;
};

/** SQL condition: deck `d` is visible to profile `:me` (its own, everyone's, or shared with it). */
export const VISIBLE_TO_ME = `(d.owner_id = :me
          OR d.visibility = 'everyone'
          OR (d.visibility = 'friends' AND EXISTS (SELECT 1 FROM deck_shares s WHERE s.deck_id = d.id AND s.profile_id = :me)))`;

/** Decks this profile may study: its own, everyone's, and friend decks shared with it. */
export function visibleDecks(db: Db, profileId: number): DeckSummary[] {
  const rows = db
    .prepare(
      `SELECT d.id, d.title, d.source_label, d.visibility, d.created_at, p.nickname AS owner, d.owner_id,
              (SELECT COUNT(*) FROM questions q WHERE q.deck_id = d.id AND q.flagged = 0) AS question_count
       FROM decks d JOIN profiles p ON p.id = d.owner_id
       WHERE ${VISIBLE_TO_ME}
       ORDER BY d.owner_id = :me DESC, d.created_at DESC, d.id DESC`,
    )
    .all({ me: profileId }) as Array<{
    id: number;
    title: string;
    source_label: string;
    visibility: Visibility;
    created_at: string;
    owner: string;
    owner_id: number;
    question_count: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    sourceLabel: r.source_label,
    visibility: r.visibility,
    owner: r.owner,
    mine: r.owner_id === profileId,
    questionCount: r.question_count,
    createdAt: r.created_at,
  }));
}

/** Who is looking at a deck. Admins see and edit every deck. */
export type Viewer = { id: number; admin?: boolean };

type DeckRow = { id: number; owner_id: number; title: string; source_label: string; visibility: Visibility; created_at: string; owner: string };

export function canView(db: Db, viewer: Viewer, deck: { id: number; owner_id: number; visibility: Visibility }): boolean {
  if (viewer.admin || deck.owner_id === viewer.id || deck.visibility === "everyone") return true;
  return deck.visibility === "friends" && db.prepare("SELECT 1 FROM deck_shares WHERE deck_id = ? AND profile_id = ?").get(deck.id, viewer.id) !== undefined;
}

/** Loads a deck the viewer may see, or throws 404 (403 with `edit` when they may see but not change it). */
export function accessDeck(db: Db, viewer: Viewer, deckId: number, need: "view" | "edit" = "view") {
  const row = db
    .prepare("SELECT d.*, p.nickname AS owner FROM decks d JOIN profiles p ON p.id = d.owner_id WHERE d.id = ?")
    .get(deckId) as DeckRow | undefined;
  if (!row || !canView(db, viewer, row)) throw new HttpError(404, "deck_not_found", "That deck doesn't exist or isn't shared with you.");
  const canEdit = Boolean(viewer.admin) || row.owner_id === viewer.id;
  if (need === "edit" && !canEdit) throw new HttpError(403, "not_owner", "Only the deck's owner can change it.");
  return { row, canEdit };
}

export type QuestionView = {
  id: number;
  type: QuestionDraft["type"];
  prompt: string;
  choices: string[];
  answer: string;
  acceptedAnswers: string[];
  explanation: string;
  sourceQuote: string;
  flagged: boolean;
};

export type QuestionRow = {
  id: number;
  type: QuestionDraft["type"];
  prompt: string;
  choices: string;
  answer: string;
  accepted_answers: string;
  explanation: string;
  source_quote: string;
  flagged: number;
};

export function questionView(q: QuestionRow): QuestionView {
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    choices: JSON.parse(q.choices),
    answer: q.answer,
    acceptedAnswers: JSON.parse(q.accepted_answers),
    explanation: q.explanation,
    sourceQuote: q.source_quote,
    flagged: q.flagged === 1,
  };
}

/** Questions in deck order; flagged ones only when `includeFlagged` (editors). */
export function deckQuestions(db: Db, deckId: number, includeFlagged: boolean): QuestionView[] {
  const rows = db
    .prepare(`SELECT * FROM questions WHERE deck_id = ? ${includeFlagged ? "" : "AND flagged = 0"} ORDER BY position, id`)
    .all(deckId) as QuestionRow[];
  return rows.map(questionView);
}

export function deckDetail(db: Db, viewer: Viewer, deckId: number) {
  const { row, canEdit } = accessDeck(db, viewer, deckId);
  const sharedWith = canEdit
    ? (db.prepare("SELECT profile_id FROM deck_shares WHERE deck_id = ? ORDER BY profile_id").all(deckId) as Array<{ profile_id: number }>).map(
        (s) => s.profile_id,
      )
    : undefined;
  return {
    deck: {
      id: row.id,
      title: row.title,
      sourceLabel: row.source_label,
      visibility: row.visibility,
      owner: row.owner,
      mine: row.owner_id === viewer.id,
      canEdit,
      createdAt: row.created_at,
      sharedWith,
    },
    questions: deckQuestions(db, deckId, canEdit),
  };
}

export type DeckChange = { title?: string; visibility?: Visibility; sharedWith?: number[] };

export function updateDeck(db: Db, viewer: Viewer, deckId: number, change: DeckChange): void {
  const { row } = accessDeck(db, viewer, deckId, "edit");
  const visibility = change.visibility ?? row.visibility;
  db.exec("BEGIN");
  try {
    if (change.title !== undefined) db.prepare("UPDATE decks SET title = ? WHERE id = ?").run(change.title, deckId);
    db.prepare("UPDATE decks SET visibility = ? WHERE id = ?").run(visibility, deckId);
    if (visibility !== "friends") db.prepare("DELETE FROM deck_shares WHERE deck_id = ?").run(deckId);
    else if (change.sharedWith) {
      const friendOfOwner = db.prepare(
        `SELECT 1 FROM friendships WHERE status = 'accepted'
         AND ((requester_id = :a AND addressee_id = :b) OR (requester_id = :b AND addressee_id = :a))`,
      );
      for (const id of change.sharedWith) {
        if (!friendOfOwner.get({ a: row.owner_id, b: id })) throw new HttpError(400, "not_friends", "You can only share a deck with your friends.");
      }
      db.prepare("DELETE FROM deck_shares WHERE deck_id = ?").run(deckId);
      const add = db.prepare("INSERT INTO deck_shares (deck_id, profile_id) VALUES (?, ?)");
      for (const id of new Set(change.sharedWith)) add.run(deckId, id);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function deleteDeck(db: Db, viewer: Viewer, deckId: number): void {
  accessDeck(db, viewer, deckId, "edit");
  db.prepare("DELETE FROM decks WHERE id = ?").run(deckId);
}

/** The deck a question belongs to, checked for edit rights. */
function questionForEdit(db: Db, viewer: Viewer, questionId: number): number {
  const q = db.prepare("SELECT deck_id FROM questions WHERE id = ?").get(questionId) as { deck_id: number } | undefined;
  if (!q) throw new HttpError(404, "question_not_found", "That question doesn't exist.");
  accessDeck(db, viewer, q.deck_id, "edit");
  return q.deck_id;
}

export function flagQuestion(db: Db, viewer: Viewer, questionId: number, flagged: boolean): void {
  questionForEdit(db, viewer, questionId);
  db.prepare("UPDATE questions SET flagged = ? WHERE id = ?").run(flagged ? 1 : 0, questionId);
}

export function deleteQuestion(db: Db, viewer: Viewer, questionId: number): void {
  questionForEdit(db, viewer, questionId);
  db.prepare("DELETE FROM questions WHERE id = ?").run(questionId);
}
