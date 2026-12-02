import type { QuestionDraft } from "../shared/question.ts";
import type { Db } from "./db.ts";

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

/** Decks this profile may study: its own, everyone's, and friend decks shared with it. */
export function visibleDecks(db: Db, profileId: number): DeckSummary[] {
  const rows = db
    .prepare(
      `SELECT d.id, d.title, d.source_label, d.visibility, d.created_at, p.nickname AS owner, d.owner_id,
              (SELECT COUNT(*) FROM questions q WHERE q.deck_id = d.id AND q.flagged = 0) AS question_count
       FROM decks d JOIN profiles p ON p.id = d.owner_id
       WHERE d.owner_id = :me
          OR d.visibility = 'everyone'
          OR (d.visibility = 'friends' AND EXISTS (SELECT 1 FROM deck_shares s WHERE s.deck_id = d.id AND s.profile_id = :me))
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
