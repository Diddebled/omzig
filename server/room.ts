import { gradeAnswer } from "../shared/grading.ts";
import type { QuestionView } from "./decks.ts";

/**
 * One multiplayer room: a pure state machine with no I/O. Every call takes the time (`now`, in ms)
 * so tests drive it with a fake clock and the socket layer with the real one. The room holds the
 * answers and the timer; views sent to screens never include an answer before its reveal.
 */

export const revealMs = 5000;

export type Mode = "race" | "survival";
export type RoomQuestion = Pick<QuestionView, "id" | "prompt" | "choices" | "answer" | "acceptedAnswers"> & { type: "mcq" | "true_false" | "fill" };
export type RoomSettings = { hostId: number; mode: Mode; seconds: 10 | 20 | 30; lives: number; questions: RoomQuestion[] };
export type Phase = "lobby" | "question" | "reveal" | "podium";
export type Result = "correct" | "wrong" | "missed";

/** Short answers need AI grading, so they stay out of multiplayer. */
export function playableQuestions(questions: QuestionView[]): RoomQuestion[] {
  return questions
    .filter((q): q is QuestionView & { type: RoomQuestion["type"] } => q.type !== "short")
    .map(({ id, type, prompt, choices, answer, acceptedAnswers }) => ({ id, type, prompt, choices, answer, acceptedAnswers }));
}

export class RoomError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Answer = { given: string; correct: boolean; points: number };
type Player = {
  id: number;
  nickname: string;
  score: number;
  lives: number;
  /** The question that knocked them out (Survival). */
  outAt: number | null;
  /** Joined a Survival game after it started, so only watches. */
  spectator: boolean;
  connected: boolean;
  answers: Map<number, Answer>;
  /** Per question: lost a life on it. */
  lostLife: Set<number>;
};
type Outcome = { knockedOut: number[]; spared: boolean; skipped: boolean };

export type Standing = { id: number; nickname: string; score: number; rank: number; lives?: number; out?: boolean };

export class Room {
  readonly settings: RoomSettings;
  private phase: Phase = "lobby";
  private index = -1;
  private deadline: number | null = null;
  private pausedLeft: number | null = null;
  private players = new Map<number, Player>();
  private outcomes = new Map<number, Outcome>();
  private startedWith = 0;

  constructor(settings: RoomSettings) {
    this.settings = settings;
  }

  get hostId() {
    return this.settings.hostId;
  }

  join(id: number, nickname: string, _now: number): { role: "player" | "spectator"; rejoined: boolean } {
    const known = this.players.get(id);
    if (known) {
      known.connected = true;
      return { role: known.spectator || known.outAt !== null ? "spectator" : "player", rejoined: true };
    }
    const name = nickname.trim().replace(/\s+/g, " ").slice(0, 24);
    if (!name) throw new RoomError("nickname_missing", "Pick a nickname first.");
    if ([...this.players.values()].some((p) => p.nickname.toLowerCase() === name.toLowerCase())) {
      throw new RoomError("nickname_taken", "Someone in this room already has that nickname. Pick another.");
    }
    if (this.phase === "podium") throw new RoomError("game_over", "This game has finished.");
    const spectator = this.phase !== "lobby" && this.settings.mode === "survival";
    this.players.set(id, { id, nickname: name, score: 0, lives: this.settings.lives, outAt: null, spectator, connected: true, answers: new Map(), lostLife: new Set() });
    return { role: spectator ? "spectator" : "player", rejoined: false };
  }

  leave(id: number, _now: number) {
    if (this.phase === "lobby") this.players.delete(id);
    else {
      const p = this.players.get(id);
      if (p) p.connected = false;
    }
  }

  has(id: number) {
    return this.players.has(id);
  }

  start(now: number) {
    if (this.phase !== "lobby") throw new RoomError("already_started", "This game has already started.");
    if (this.settings.questions.length === 0) throw new RoomError("no_questions", "This deck has no questions that work in multiplayer.");
    if (this.players.size === 0) throw new RoomError("no_players", "Wait for at least one player to join.");
    this.startedWith = this.players.size;
    this.openQuestion(0, now);
  }

  answer(id: number, given: string, now: number) {
    const p = this.players.get(id);
    if (!p) throw new RoomError("not_in_room", "Join the room first.");
    if (p.spectator) throw new RoomError("spectating", "You joined after the game started, so you're watching this one.");
    if (p.outAt !== null) throw new RoomError("knocked_out", "You're out of lives, so you're watching the rest.");
    if (this.phase !== "question") throw new RoomError("not_answering", "Time's up for this question.");
    if (this.deadline === null) throw new RoomError("paused", "The game is paused.");
    if (now >= this.deadline) throw new RoomError("not_answering", "Time's up for this question.");
    if (p.answers.has(this.index)) throw new RoomError("already_answered", "You've already answered this one.");
    const question = this.question()!;
    const correct = gradeAnswer(question, given) === "correct";
    const total = this.settings.seconds * 1000;
    const points = correct ? 500 + Math.round((500 * (this.deadline - now)) / total) : 0;
    p.answers.set(this.index, { given, correct, points });
    const waiting = this.active().filter((q) => q.connected && !q.answers.has(this.index));
    if (waiting.length === 0) this.reveal(now, false);
  }

  /** Moves on when a deadline has passed. Returns true when something changed. */
  tick(now: number): boolean {
    if (this.deadline === null || now < this.deadline) return false;
    if (this.phase === "question") this.reveal(this.deadline, false);
    else if (this.phase === "reveal") this.advance(now);
    return true;
  }

  /** When `tick` next has work to do, or null when nothing is waiting on the clock. */
  nextDeadline(): number | null {
    return this.deadline;
  }

  pause(now: number) {
    if (this.phase !== "question" && this.phase !== "reveal") throw new RoomError("not_running", "There's nothing to pause.");
    if (this.deadline === null) return;
    this.pausedLeft = Math.max(0, this.deadline - now);
    this.deadline = null;
  }

  resume(now: number) {
    if (this.pausedLeft === null) return;
    this.deadline = now + this.pausedLeft;
    this.pausedLeft = null;
  }

  /** The host moves on now: a question goes to its reveal, a reveal to the next question. */
  skip(now: number) {
    this.pausedLeft = null;
    if (this.phase === "question") this.reveal(now, true);
    else if (this.phase === "reveal") this.advance(now);
    else throw new RoomError("not_running", "There's nothing to skip.");
  }

  end() {
    this.phase = "podium";
    this.deadline = null;
    this.pausedLeft = null;
  }

  hostView(now: number) {
    const question = this.question();
    const outcome = this.outcomes.get(this.index);
    const counts: Record<string, number> = {};
    for (const p of this.players.values()) {
      const a = p.answers.get(this.index);
      if (a) counts[a.given] = (counts[a.given] ?? 0) + 1;
    }
    return {
      ...this.common(now),
      players: [...this.players.values()].map((p) => ({ id: p.id, nickname: p.nickname, connected: p.connected, spectator: p.spectator, out: p.outAt !== null })),
      ...(question && (this.phase === "question" || this.phase === "reveal") && { question: this.publicQuestion(question) }),
      answered: this.active().filter((p) => p.answers.has(this.index)).length,
      answering: this.active().length,
      ...(this.phase === "reveal" &&
        question &&
        outcome && {
          reveal: {
            answer: question.answer,
            counts,
            right: [...this.players.values()].filter((p) => p.answers.get(this.index)?.correct).length,
            knockedOut: outcome.knockedOut.map((id) => this.players.get(id)!.nickname),
            spared: outcome.spared,
          },
        }),
      leaderboard: this.standings(),
    };
  }

  playerView(id: number, now: number) {
    const p = this.players.get(id);
    if (!p) throw new RoomError("not_in_room", "Join the room first.");
    const question = this.question();
    const standings = this.standings();
    const mine = standings.find((s) => s.id === id);
    const answer = p.answers.get(this.index);
    const outcome = this.outcomes.get(this.index);
    const playing = !p.spectator && (p.outAt === null || p.outAt >= this.index);
    return {
      ...this.common(now),
      me: { nickname: p.nickname, score: p.score, rank: mine?.rank ?? null, lives: p.lives, out: p.outAt !== null, spectator: p.spectator },
      ...(question && (this.phase === "question" || this.phase === "reveal") && { question: this.publicQuestion(question) }),
      ...(this.phase === "question" && { answered: Boolean(answer) }),
      ...(this.phase === "reveal" &&
        question &&
        outcome && {
          reveal: {
            answer: question.answer,
            given: answer?.given ?? null,
            /** Null for someone only watching this question. */
            result: (playing ? (answer ? (answer.correct ? "correct" : "wrong") : "missed") : null) as Result | null,
            points: answer?.points ?? 0,
            lostLife: p.lostLife.has(this.index),
            knockedOut: outcome.knockedOut.includes(id),
            spared: outcome.spared,
          },
        }),
      ...((this.phase === "reveal" || this.phase === "podium") && { leaderboard: standings }),
    };
  }

  private common(now: number) {
    const endsIn = this.deadline !== null ? Math.max(0, this.deadline - now) : this.pausedLeft;
    return {
      phase: this.phase,
      mode: this.settings.mode,
      seconds: this.settings.seconds,
      lives: this.settings.lives,
      questionNumber: this.index + 1,
      questionCount: this.settings.questions.length,
      paused: this.pausedLeft !== null,
      endsIn,
    };
  }

  private question() {
    return this.settings.questions[this.index];
  }

  private publicQuestion(q: RoomQuestion) {
    return { type: q.type, prompt: q.prompt, choices: q.choices };
  }

  /** Players still in the game: not watching and not knocked out. */
  private active() {
    return [...this.players.values()].filter((p) => !p.spectator && p.outAt === null);
  }

  private openQuestion(index: number, now: number) {
    this.phase = "question";
    this.index = index;
    this.deadline = now + this.settings.seconds * 1000;
    this.pausedLeft = null;
  }

  /** Points land here, not when answering, so scores give nothing away mid-question. */
  private reveal(now: number, skipped: boolean) {
    for (const p of this.players.values()) p.score += p.answers.get(this.index)?.points ?? 0;
    const knockedOut: number[] = [];
    let spared = false;
    if (this.settings.mode === "survival") {
      const active = this.active();
      const losers = active.filter((p) => {
        const a = p.answers.get(this.index);
        return a ? !a.correct : !skipped;
      });
      spared = losers.length > 0 && losers.length === active.length && losers.every((p) => p.lives === 1);
      if (!spared) {
        for (const p of losers) {
          p.lives -= 1;
          p.lostLife.add(this.index);
          if (p.lives === 0) {
            p.outAt = this.index;
            knockedOut.push(p.id);
          }
        }
      }
    }
    this.outcomes.set(this.index, { knockedOut, spared, skipped });
    this.phase = "reveal";
    this.deadline = now + revealMs;
    this.pausedLeft = null;
  }

  private advance(now: number) {
    const lastStanding = this.settings.mode === "survival" && this.startedWith > 1 && this.active().length <= 1;
    if (this.index + 1 >= this.settings.questions.length || lastStanding) this.end();
    else this.openQuestion(this.index + 1, now);
  }

  /** Race: by score. Survival: survivors first, then the later someone was knocked out; score breaks ties. */
  private standings(): Standing[] {
    const survival = this.settings.mode === "survival";
    const ranked = [...this.players.values()]
      .filter((p) => !p.spectator)
      .sort((a, b) => {
        if (survival) {
          const outA = a.outAt ?? Infinity;
          const outB = b.outAt ?? Infinity;
          if (outA !== outB) return outB - outA;
        }
        return b.score - a.score || a.nickname.localeCompare(b.nickname);
      });
    const key = (p: Player) => `${survival ? (p.outAt ?? "in") : ""}:${p.score}`;
    let rank = 0;
    return ranked.map((p, i) => {
      if (i === 0 || key(ranked[i - 1]!) !== key(p)) rank = i + 1;
      return { id: p.id, nickname: p.nickname, score: p.score, rank, ...(survival && { lives: p.lives, out: p.outAt !== null }) };
    });
  }
}
