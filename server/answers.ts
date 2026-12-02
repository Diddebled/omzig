import { nextStreak, xpForAnswer } from "../shared/game.ts";
import { gradeAnswer } from "../shared/grading.ts";
import type { Db } from "./db.ts";
import { accessDeck, questionView, type Viewer } from "./decks.ts";
import { HttpError } from "./http.ts";
import type { ProfileRow } from "./profiles.ts";
import { scheduleCard } from "./review.ts";
import { localDay } from "./time.ts";

export type AnswerInput = {
  questionId: number;
  mode: "quiz" | "review";
  answer: string;
  /** For short answers graded by the player: true for "I got it". */
  selfGrade?: boolean;
  /** Correct answers in a row before this one, as the client counted them. */
  inARow: number;
};

export type AnswerResult =
  | { grade: "needs_self_grade" }
  | {
      grade: "correct" | "wrong";
      correct: boolean;
      xp: number;
      inARow: number;
      profile: { xp: number; streak: number };
      /** Review mode only: when this card comes back (ISO time). */
      nextDue?: string;
    };

/** Loads a question the viewer may study. */
export function studyQuestion(db: Db, viewer: Viewer, questionId: number) {
  const row = db.prepare("SELECT * FROM questions WHERE id = ?").get(questionId) as Parameters<typeof questionView>[0] & { deck_id: number } | undefined;
  if (!row) throw new HttpError(404, "question_not_found", "That question doesn't exist.");
  accessDeck(db, viewer, row.deck_id);
  return questionView(row);
}

/** Grades an answer, then records it with its XP and the day's streak. */
export function recordAnswer(db: Db, profile: ProfileRow, input: AnswerInput, now: Date): AnswerResult {
  const question = studyQuestion(db, { id: profile.id }, input.questionId);
  let grade = gradeAnswer(question, input.answer);
  if (grade === "needs_ai") {
    if (input.selfGrade === undefined) return { grade: "needs_self_grade" };
    grade = input.selfGrade ? "correct" : "wrong";
  }
  const correct = grade === "correct";
  const inARow = correct ? Math.max(0, input.inARow) + 1 : 0;
  const xp = xpForAnswer(correct, inARow);
  const day = localDay(now);
  const streak = nextStreak({ streak: profile.streak, lastStudyDay: profile.last_study_day }, day);

  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO reviews (profile_id, question_id, mode, correct, xp, day, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(profile.id, question.id, input.mode, correct ? 1 : 0, xp, day, now.toISOString());
    const updated = db
      .prepare("UPDATE profiles SET xp = xp + ?, streak = ?, last_study_day = ? WHERE id = ? RETURNING xp")
      .get(xp, streak.streak, streak.lastStudyDay, profile.id) as { xp: number };
    const nextDue = input.mode === "review" ? scheduleCard(db, profile.id, question.id, correct, now) : undefined;
    db.exec("COMMIT");
    return { grade, correct, xp, inARow, profile: { xp: updated.xp, streak: streak.streak }, ...(nextDue && { nextDue }) };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
