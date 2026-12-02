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
