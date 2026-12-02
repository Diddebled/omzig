import { nextStreak, xpForAnswer } from "../shared/game.ts";
import { gradeAnswer } from "../shared/grading.ts";
import { explainAnswer, gradeShortAnswer, type AiConfig } from "./ai.ts";
import { withAiAllowance, type AiCaller } from "./ai-limits.ts";
import type { Db } from "./db.ts";
import { accessDeck, questionView, type Viewer } from "./decks.ts";
import { HttpError } from "./http.ts";
import type { ProfileRow } from "./profiles.ts";
import { restoreCard, scheduleCard } from "./review.ts";
import { localDay } from "./time.ts";

export type AnswerInput = {
  questionId: number;
  mode: "quiz" | "review";
  answer: string;
  /** For short answers graded by the player: true for "I got it". */
  selfGrade?: boolean;
  /** Correct answers in a row before this one, as the client counted them. */
  inARow: number;
  /** The device holds an admin session, so it may study any deck. */
  asAdmin?: boolean;
};

export type AnswerResult =
  | { grade: "needs_self_grade"; reason?: string }
  | {
      grade: "correct" | "wrong";
      correct: boolean;
      xp: number;
      inARow: number;
      profile: { xp: number; streak: number };
      /** Review mode only: when this card comes back (ISO time). */
      nextDue?: string;
      /** A short answer graded by AI: one line to the player about their answer. */
      feedback?: string;
    };

/** Loads a question the viewer may study. */
export function studyQuestion(db: Db, viewer: Viewer, questionId: number) {
  const row = db.prepare("SELECT * FROM questions WHERE id = ?").get(questionId) as Parameters<typeof questionView>[0] & { deck_id: number } | undefined;
  if (!row) throw new HttpError(404, "question_not_found", "That question doesn't exist.");
  accessDeck(db, viewer, row.deck_id);
  return questionView(row);
}

export type AiContext = { config: AiConfig; caller: AiCaller; now: () => Date };

const fallbackReason: Record<string, string> = {
  ai_not_configured: "AI grading is off, so check this one yourself.",
  ai_limit: "AI grading has hit today's limit on this device, so check this one yourself.",
};

/**
 * Grades an answer and records it. Short answers go to the AI unless the player already graded
 * themselves; when the AI can't be used, the player is asked to grade themselves and told why.
 */
export async function answerQuestion(db: Db, profile: ProfileRow, input: AnswerInput, ai: AiContext): Promise<AnswerResult> {
  const question = studyQuestion(db, { id: profile.id, admin: input.asAdmin }, input.questionId);
  if (gradeAnswer(question, input.answer) !== "needs_ai" || input.selfGrade !== undefined) {
    return recordAnswer(db, profile, input, ai.now());
  }
  let verdict: { correct: boolean; feedback: string };
  try {
    verdict = await withAiAllowance(db, ai.config, ai.caller, "grade", ai.now, () =>
      gradeShortAnswer({ config: ai.config }, { prompt: question.prompt, modelAnswer: question.answer, keyPoints: question.acceptedAnswers, given: input.answer }),
    );
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    return { grade: "needs_self_grade", reason: fallbackReason[err.code] ?? "AI grading didn't work this time, so check this one yourself." };
  }
  const result = recordAnswer(db, profile, { ...input, selfGrade: verdict.correct }, ai.now());
  if (result.grade === "needs_self_grade" || !verdict.feedback.trim()) return result;
  return { ...result, feedback: verdict.feedback.trim() };
}

/** "Explain more" after a wrong answer: the AI explains the right answer against the player's. */
export async function explainQuestion(db: Db, viewer: Viewer, input: { questionId: number; answer: string }, ai: AiContext) {
  const question = studyQuestion(db, viewer, input.questionId);
  return withAiAllowance(db, ai.config, ai.caller, "explain", ai.now, () =>
    explainAnswer({ config: ai.config }, { prompt: question.prompt, answer: question.answer, explanation: question.explanation, given: input.answer }),
  );
}

/**
 * "I was right": the player overrules the AI's wrong verdict on their latest answer to a short
 * question. The wrong answer is taken back (its card too, in review) and recorded as right.
 */
export function overruleAnswer(db: Db, profile: ProfileRow, input: { questionId: number; answer: string; inARow: number; asAdmin?: boolean }, now: Date): AnswerResult {
  const question = studyQuestion(db, { id: profile.id, admin: input.asAdmin }, input.questionId);
  const last = db
    .prepare("SELECT id, mode, correct, card_before FROM reviews WHERE profile_id = ? AND question_id = ? ORDER BY id DESC LIMIT 1")
    .get(profile.id, question.id) as { id: number; mode: "quiz" | "review"; correct: number; card_before: string | null } | undefined;
  if (question.type !== "short" || !last || last.correct) {
    throw new HttpError(409, "nothing_to_overrule", "Only a short answer marked wrong can be changed to right.");
  }
  return recordAnswer(db, profile, { ...input, mode: last.mode, selfGrade: true }, now, last);
}

/** Grades an answer, then records it with its XP and the day's streak. `replacing` is an earlier answer it takes back. */
export function recordAnswer(
  db: Db,
  profile: ProfileRow,
  input: AnswerInput,
  now: Date,
  replacing?: { id: number; mode: string; card_before: string | null },
): AnswerResult {
  const question = studyQuestion(db, { id: profile.id, admin: input.asAdmin }, input.questionId);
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
    if (replacing) {
      db.prepare("DELETE FROM reviews WHERE id = ?").run(replacing.id);
      if (replacing.mode === "review") restoreCard(db, profile.id, question.id, replacing.card_before);
    }
    const card = input.mode === "review" ? scheduleCard(db, profile.id, question.id, correct, now) : undefined;
    db.prepare(
      "INSERT INTO reviews (profile_id, question_id, mode, correct, xp, day, answered_at, card_before) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(profile.id, question.id, input.mode, correct ? 1 : 0, xp, day, now.toISOString(), card?.before ?? null);
    const updated = db
      .prepare("UPDATE profiles SET xp = xp + ?, streak = ?, last_study_day = ? WHERE id = ? RETURNING xp")
      .get(xp, streak.streak, streak.lastStudyDay, profile.id) as { xp: number };
    const nextDue = card?.due;
    db.exec("COMMIT");
    return { grade, correct, xp, inARow, profile: { xp: updated.xp, streak: streak.streak }, ...(nextDue && { nextDue }) };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
