import { describe, expect, test } from "vitest";
import { Room, playableQuestions, type RoomQuestion } from "./room.ts";

const questions: RoomQuestion[] = [
  { id: 1, type: "mcq", prompt: "Capital of France?", choices: ["Paris", "Lyon", "Nice", "Lille"], answer: "Paris", acceptedAnswers: [] },
  { id: 2, type: "true_false", prompt: "The Moon is a planet.", choices: ["True", "False"], answer: "False", acceptedAnswers: [] },
  { id: 3, type: "fill", prompt: "Water is made of hydrogen and ____.", choices: [], answer: "oxygen", acceptedAnswers: [] },
];

const HOST = 100;
const [ANA, BEN, CAT] = [1, 2, 3];
const s = (seconds: number) => seconds * 1000;

function room(mode: "race" | "survival" = "race", extra: { lives?: number; qs?: RoomQuestion[] } = {}) {
  return new Room({ hostId: HOST, mode, seconds: 20, lives: extra.lives ?? 3, questions: extra.qs ?? questions });
}

function started(mode: "race" | "survival" = "race", extra: { lives?: number; qs?: RoomQuestion[] } = {}) {
  const r = room(mode, extra);
  r.join(ANA, "Ana", 0);
  r.join(BEN, "Ben", 0);
  r.start(0);
  return r;
}

/** Runs the clock to the end of the current question, then to the end of its reveal. */
function finishQuestion(r: Room, from: number) {
  r.tick(from + s(20));
  r.tick(from + s(25));
  return from + s(25);
}

describe("playable questions", () => {
  test("keeps multiple choice, true or false and fill in, and drops short answers", () => {
    const short = { id: 9, type: "short" as const, prompt: "Why?", choices: [], answer: "Because.", acceptedAnswers: [], explanation: "", sourceQuote: "", flagged: false };
    const mcq = { ...questions[0]!, explanation: "", sourceQuote: "", flagged: false };
    expect(playableQuestions([short, mcq]).map((q) => q.id)).toEqual([1]);
  });
});

describe("lobby", () => {
  test("players join with a nickname, and the host sees them", () => {
    const r = room();
    expect(r.join(ANA, "Ana", 0)).toEqual({ role: "player", rejoined: false });
    r.join(BEN, "Ben", 0);
    expect(r.hostView(0)).toMatchObject({ phase: "lobby", players: [{ nickname: "Ana" }, { nickname: "Ben" }] });
  });

  test("a nickname already in the room is refused", () => {
    const r = room();
    r.join(ANA, "Ana", 0);
    expect(() => r.join(BEN, " ana ", 0)).toThrow(expect.objectContaining({ code: "nickname_taken" }));
  });

  test("a player who leaves the lobby is gone from it", () => {
    const r = room();
    r.join(ANA, "Ana", 0);
    r.leave(ANA, 0);
    expect(r.hostView(0).players).toEqual([]);
  });

  test("the game can't start without players or playable questions", () => {
    expect(() => room().start(0)).toThrow(expect.objectContaining({ code: "no_players" }));
    const r = room("race", { qs: [] });
    r.join(ANA, "Ana", 0);
    expect(() => r.start(0)).toThrow(expect.objectContaining({ code: "no_questions" }));
  });
});

describe("a question", () => {
  test("players see the question without its answer, with the time left", () => {
    const r = started();
    const view = r.playerView(ANA, s(5));
    expect(view).toMatchObject({ phase: "question", questionNumber: 1, questionCount: 3, endsIn: s(15), question: { type: "mcq", prompt: "Capital of France?" } });
    expect(JSON.stringify(view)).not.toContain('"answer"');
    expect(JSON.stringify(r.hostView(s(5)))).not.toContain('"answer"');
  });

  test("a right answer scores 500 plus up to 500 for speed; a wrong one scores nothing", () => {
    const r = started();
    r.answer(ANA, "Paris", s(5));
    r.answer(BEN, "Lyon", s(6));
    expect(r.playerView(ANA, s(6)).reveal).toMatchObject({ result: "correct", points: 875, answer: "Paris" });
    expect(r.playerView(BEN, s(6)).reveal).toMatchObject({ result: "wrong", points: 0 });
  });

  test("scores stay hidden until the reveal, so nobody can tell early who was right", () => {
    const r = started();
    r.answer(ANA, "Paris", s(1));
    expect(r.playerView(ANA, s(1)).me.score).toBe(0);
    expect(r.hostView(s(1)).leaderboard.map((p) => p.score)).toEqual([0, 0]);
    r.tick(s(20));
    expect(r.playerView(ANA, s(20)).me.score).toBe(975);
  });

  test("fill in answers forgive small typos", () => {
    const r = started("race", { qs: [questions[2]!] });
    r.answer(ANA, "Oxigen", 0);
    r.answer(BEN, "nitrogen", 0);
    expect(r.playerView(ANA, 0).reveal).toMatchObject({ result: "correct", points: 1000 });
    expect(r.playerView(BEN, 0).reveal).toMatchObject({ result: "wrong" });
  });

  test("the reveal starts as soon as every player has answered", () => {
    const r = started();
    r.answer(ANA, "Paris", s(2));
    expect(r.hostView(s(2))).toMatchObject({ phase: "question", answered: 1, answering: 2 });
    r.answer(BEN, "Paris", s(3));
    expect(r.hostView(s(3))).toMatchObject({ phase: "reveal", endsIn: s(5), reveal: { answer: "Paris", counts: { Paris: 2 }, right: 2 } });
  });

  test("a player can't change their answer, and can't answer after time is up", () => {
    const r = started();
    r.answer(ANA, "Lyon", s(1));
    expect(() => r.answer(ANA, "Paris", s(2))).toThrow(expect.objectContaining({ code: "already_answered" }));
    r.tick(s(20));
    expect(() => r.answer(BEN, "Paris", s(20))).toThrow(expect.objectContaining({ code: "not_answering" }));
  });

  test("no answer by the deadline counts as missed", () => {
    const r = started();
    r.answer(ANA, "Paris", s(1));
    expect(r.tick(s(19))).toBe(false);
    expect(r.tick(s(20))).toBe(true);
    expect(r.playerView(BEN, s(20)).reveal).toMatchObject({ result: "missed", points: 0 });
  });
});

describe("reveal, leaderboard and podium", () => {
  test("the reveal moves on to the next question by itself after 5 seconds", () => {
    const r = started();
    r.tick(s(20));
    expect(r.tick(s(24))).toBe(false);
    r.tick(s(25));
    expect(r.playerView(ANA, s(25))).toMatchObject({ phase: "question", questionNumber: 2, endsIn: s(20) });
  });

  test("the leaderboard ranks players by score, sharing a rank on a tie", () => {
    const r = started();
    r.join(CAT, "Cat", 0);
    r.answer(ANA, "Paris", s(10));
    r.answer(BEN, "Paris", 0);
    r.answer(CAT, "Paris", s(10));
    expect(r.hostView(s(10)).leaderboard).toEqual([
      { id: BEN, nickname: "Ben", score: 1000, rank: 1 },
      { id: ANA, nickname: "Ana", score: 750, rank: 2 },
      { id: CAT, nickname: "Cat", score: 750, rank: 2 },
    ]);
    expect(r.playerView(CAT, s(10)).me).toMatchObject({ score: 750, rank: 2 });
  });

  test("after the last question comes the podium", () => {
    const r = started();
    let t = 0;
    for (let i = 0; i < 3; i++) {
      r.answer(ANA, questions[i]!.answer, t);
      t = finishQuestion(r, t);
    }
    expect(r.hostView(t)).toMatchObject({ phase: "podium", endsIn: null, leaderboard: [{ nickname: "Ana", rank: 1 }, { nickname: "Ben", rank: 2 }] });
    expect(r.nextDeadline()).toBeNull();
  });

  test("the host can end the game early", () => {
    const r = started();
    r.end();
    expect(r.hostView(0).phase).toBe("podium");
  });
});

describe("pause and skip", () => {
  test("pausing stops the clock, and resuming gives back the time that was left", () => {
    const r = started();
    r.pause(s(5));
    expect(r.tick(s(60))).toBe(false);
    expect(r.playerView(ANA, s(60))).toMatchObject({ paused: true, endsIn: s(15) });
    expect(() => r.answer(ANA, "Paris", s(60))).toThrow(expect.objectContaining({ code: "paused" }));
    r.resume(s(60));
    r.answer(ANA, "Paris", s(65));
    expect(r.tick(s(75))).toBe(true);
    expect(r.playerView(ANA, s(75)).me.score).toBe(750);
  });

  test("skipping a question reveals it now; skipping the reveal moves on now", () => {
    const r = started();
    r.answer(ANA, "Paris", s(1));
    r.skip(s(2));
    expect(r.playerView(ANA, s(2)).reveal).toMatchObject({ result: "correct" });
    r.skip(s(3));
    expect(r.playerView(ANA, s(3))).toMatchObject({ phase: "question", questionNumber: 2 });
  });
});

describe("rejoining and joining late", () => {
  test("a player who drops out keeps their score and comes back to the current screen", () => {
    const r = started();
    r.answer(ANA, "Paris", 0);
    r.leave(ANA, s(1));
    let t = finishQuestion(r, 0);
    t = finishQuestion(r, t);
    expect(r.join(ANA, "Ana", t)).toEqual({ role: "player", rejoined: true });
    expect(r.playerView(ANA, t)).toMatchObject({ phase: "question", questionNumber: 3, me: { score: 1000 } });
  });

  test("a question slept through counts as missed", () => {
    const r = started();
    r.leave(BEN, 0);
    r.tick(s(20));
    r.join(BEN, "Ben", s(21));
    expect(r.playerView(BEN, s(21)).reveal).toMatchObject({ result: "missed" });
  });

  test("players who dropped out don't hold up the question", () => {
    const r = started();
    r.leave(BEN, 0);
    r.answer(ANA, "Paris", s(1));
    expect(r.hostView(s(1)).phase).toBe("reveal");
  });

  test("in Race, a late player joins with 0 points and plays on", () => {
    const r = started();
    r.answer(ANA, "Paris", 0);
    const t = finishQuestion(r, 0);
    expect(r.join(CAT, "Cat", t)).toEqual({ role: "player", rejoined: false });
    expect(r.playerView(CAT, t).me).toMatchObject({ score: 0 });
    r.answer(CAT, "False", t);
    expect(r.playerView(CAT, t)).toMatchObject({ phase: "question", answered: true });
    r.skip(t);
    expect(r.playerView(CAT, t).me.score).toBe(1000);
  });

  test("in Survival, a late player only watches", () => {
    const r = started("survival");
    expect(r.join(CAT, "Cat", s(1))).toEqual({ role: "spectator", rejoined: false });
    expect(() => r.answer(CAT, "Paris", s(1))).toThrow(expect.objectContaining({ code: "spectating" }));
    expect(r.playerView(CAT, s(1)).me).toMatchObject({ spectator: true });
    expect(r.hostView(s(1)).leaderboard.map((p) => p.nickname)).toEqual(["Ana", "Ben"]);
    r.skip(s(2));
    expect(r.playerView(CAT, s(2)).reveal).toMatchObject({ answer: "Paris", result: null, points: 0 });
  });
});

describe("Survival", () => {
  test("a wrong answer or a miss costs a life", () => {
    const r = started("survival");
    r.answer(ANA, "Paris", 0);
    r.tick(s(20));
    expect(r.playerView(ANA, s(20)).me).toMatchObject({ lives: 3 });
    expect(r.playerView(BEN, s(20))).toMatchObject({ me: { lives: 2 }, reveal: { result: "missed", lostLife: true } });
  });

  test("losing the last life knocks a player out, and they watch from then on", () => {
    const r = room("survival", { lives: 1 });
    for (const [id, name] of [[ANA, "Ana"], [BEN, "Ben"], [CAT, "Cat"]] as const) r.join(id, name, 0);
    r.start(0);
    r.answer(ANA, "Paris", 0);
    r.answer(BEN, "Paris", 0);
    r.answer(CAT, "Lyon", 0);
    expect(r.playerView(CAT, 0)).toMatchObject({ me: { lives: 0, out: true }, reveal: { knockedOut: true } });
    expect(r.hostView(0).reveal?.knockedOut).toEqual(["Cat"]);
    r.tick(s(5));
    expect(() => r.answer(CAT, "False", s(5))).toThrow(expect.objectContaining({ code: "knocked_out" }));
  });

  test("if every player left would be knocked out on one question, nobody is", () => {
    const r = started("survival", { lives: 1 });
    r.answer(ANA, "Lyon", 0);
    r.answer(BEN, "Nice", 0);
    expect(r.hostView(0).reveal).toMatchObject({ knockedOut: [], spared: true });
    expect(r.playerView(ANA, 0).me).toMatchObject({ lives: 1, out: false });
  });

  test("the game ends when one player is left, and survivors rank above the knocked out", () => {
    const r = started("survival", { lives: 1 });
    r.answer(ANA, "Lyon", 0);
    r.answer(BEN, "Paris", s(10));
    expect(r.hostView(s(10)).leaderboard.map((p) => p.nickname)).toEqual(["Ben", "Ana"]);
    r.tick(s(15));
    expect(r.hostView(s(15)).phase).toBe("podium");
  });

  test("when the deck runs out, survivors are ranked by score", () => {
    const r = started("survival", { qs: [questions[0]!] });
    r.answer(ANA, "Paris", s(10));
    r.answer(BEN, "Paris", 0);
    r.tick(s(15));
    expect(r.hostView(s(15))).toMatchObject({ phase: "podium", leaderboard: [{ nickname: "Ben" }, { nickname: "Ana" }] });
  });

  test("skipping a question costs no lives to players who hadn't answered", () => {
    const r = started("survival");
    r.answer(ANA, "Lyon", 0);
    r.skip(s(1));
    expect(r.playerView(ANA, s(1)).me.lives).toBe(2);
    expect(r.playerView(BEN, s(1))).toMatchObject({ me: { lives: 3 }, reveal: { result: "missed", lostLife: false } });
  });
});

describe("the server's timer", () => {
  test("nextDeadline says when the next tick has work to do", () => {
    const r = started();
    expect(r.nextDeadline()).toBe(s(20));
    r.tick(s(20));
    expect(r.nextDeadline()).toBe(s(25));
    r.pause(s(21));
    expect(r.nextDeadline()).toBeNull();
  });
});
