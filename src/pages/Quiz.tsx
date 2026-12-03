import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, api, type AiStatus, type DeckDetail, type Question } from "../api.ts";
import { PixelGlow } from "../components/PixelGlow.tsx";
import { useProfileContext } from "../profile.tsx";
import { untilText } from "../when.ts";

export type AnswerResult =
  | { grade: "needs_self_grade"; reason?: string }
  | {
      grade: "correct" | "wrong";
      correct: boolean;
      xp: number;
      inARow: number;
      profile: { xp: number; streak: number };
      nextDue?: string;
      feedback?: string;
    };

type Feedback = {
  correct: boolean;
  xp: number;
  given: string;
  nextDue?: string;
  aiFeedback?: string;
  /** The AI marked this short answer wrong, so the player may say "I was right". `inARow` is the count before it. */
  overrule?: { inARow: number; status: "idle" | "sending" | "error" };
};
type Explained = { status: "loading" } | { status: "done"; text: string } | { status: "error"; text: string };

function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A study round over a list of questions. Quiz mode passes a shuffled deck; review mode its due cards. */
export function StudySession({
  questions,
  mode,
  title,
  exitTo,
  exitLabel,
  onAnswered,
}: {
  questions: Question[];
  mode: "quiz" | "review";
  title: string;
  exitTo: string;
  exitLabel: string;
  onAnswered?: () => void;
}) {
  const navigate = useNavigate();
  const { refresh } = useProfileContext();
  const [round, setRound] = useState(0);
  const [roundQuestions, setRoundQuestions] = useState<Question[] | null>(null);
  const [missed, setMissed] = useState<Question[]>([]);
  const order = useMemo(() => {
    const pool = mode === "quiz" ? (roundQuestions ?? questions) : questions;
    return (mode === "quiz" ? shuffle(pool) : pool).map((q) => (q.type === "mcq" ? { ...q, choices: shuffle(q.choices) } : q));
    // `round` is a dependency so "Play again" reshuffles.
  }, [questions, mode, round, roundQuestions]);
  const [index, setIndex] = useState(0);
  const [typed, setTyped] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [selfGrading, setSelfGrading] = useState<{ reason?: string } | null>(null);
  const [explained, setExplained] = useState<Explained | null>(null);
  const [canExplain, setCanExplain] = useState(false);
  const [inARow, setInARow] = useState(0);
  const [stats, setStats] = useState({ correct: 0, xp: 0, best: 0 });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const continueRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [sheetHeight, setSheetHeight] = useState(0);

  useEffect(() => {
    api<AiStatus>("GET", "/api/ai")
      .then((s) => setCanExplain(s.explain.ok))
      .catch(() => setCanExplain(false));
  }, []);

  const done = index >= order.length;
  const question = order[index];

  useEffect(() => {
    if (feedback) continueRef.current?.focus();
  }, [feedback]);

  // Pad the question by the feedback sheet's height so the sheet never hides the answers.
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!feedback || !sheet) return setSheetHeight(0);
    const observer = new ResizeObserver(() => setSheetHeight(sheet.offsetHeight));
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [feedback]);

  useEffect(() => {
    if (done) void refresh();
  }, [done, refresh]);

  const submit = useCallback(
    async (given: string, selfGrade?: boolean) => {
      if (!question || sending) return;
      setSending(true);
      setError(null);
      try {
        const res = await api<AnswerResult>("POST", "/api/answers", { questionId: question.id, mode, answer: given, selfGrade, inARow });
        if (res.grade === "needs_self_grade") {
          setSelfGrading({ reason: res.reason });
          return;
        }
        setSelfGrading(null);
        const aiSaidWrong = !res.correct && question.type === "short" && selfGrade === undefined;
        setFeedback({
          correct: res.correct,
          xp: res.xp,
          given,
          nextDue: res.nextDue,
          aiFeedback: res.feedback,
          ...(aiSaidWrong && { overrule: { inARow, status: "idle" as const } }),
        });
        setInARow(res.inARow);
        setStats((s) => ({ correct: s.correct + (res.correct ? 1 : 0), xp: s.xp + res.xp, best: Math.max(s.best, res.inARow) }));
        onAnswered?.();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Couldn't save that answer. Try again.");
      } finally {
        setSending(false);
      }
    },
    [question, sending, mode, inARow, onAnswered],
  );

  async function explainMore() {
    if (!question || !feedback) return;
    setExplained({ status: "loading" });
    try {
      const res = await api<{ explanation: string }>("POST", "/api/explain", { questionId: question.id, answer: feedback.given });
      setExplained({ status: "done", text: res.explanation });
    } catch (err) {
      setExplained({ status: "error", text: err instanceof ApiError ? err.message : "Couldn't get an explanation. Try again." });
    }
  }

  async function overrule() {
    if (!question || !feedback?.overrule) return;
    const { inARow: before } = feedback.overrule;
    setFeedback({ ...feedback, overrule: { inARow: before, status: "sending" } });
    try {
      const res = await api<AnswerResult>("POST", "/api/answers/overrule", { questionId: question.id, answer: feedback.given, inARow: before });
      if (res.grade === "needs_self_grade") return;
      setFeedback({ correct: true, xp: res.xp, given: feedback.given, nextDue: res.nextDue, aiFeedback: "Marked right, as you said." });
      setExplained(null);
      setInARow(res.inARow);
      setStats((s) => ({ correct: s.correct + 1, xp: s.xp + res.xp, best: Math.max(s.best, res.inARow) }));
    } catch {
      setFeedback({ ...feedback, overrule: { inARow: before, status: "error" } });
    }
  }

  function next() {
    if (!feedback || !question || feedback.overrule?.status === "sending") return;
    if (mode === "quiz" && !feedback.correct) setMissed((items) => [...items, question]);
    setFeedback(null);
    setExplained(null);
    setTyped("");
    setIndex((i) => i + 1);
  }

  function restart(retryMissed = false) {
    setRoundQuestions(retryMissed ? missed : null);
    setMissed([]);
    setRound((r) => r + 1);
    setIndex(0);
    setInARow(0);
    setStats({ correct: 0, xp: 0, best: 0 });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (!question || feedback || selfGrading) return;
      const n = Number(e.key);
      if ((question.type === "mcq" || question.type === "true_false") && n >= 1 && n <= question.choices.length) {
        void submit(question.choices[n - 1]!);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [question, feedback, selfGrading, submit]);

  if (done) {
    return (
      <Results
        mode={mode}
        title={title}
        total={order.length}
        stats={stats}
        exitTo={exitTo}
        exitLabel={exitLabel}
        onAgain={mode === "quiz" ? () => restart() : undefined}
        onRetryMissed={mode === "quiz" && missed.length > 0 ? () => restart(true) : undefined}
        missedCount={missed.length}
      />
    );
  }
  if (!question) return null;

  const answered = feedback !== null;
  const progress = (index + (answered ? 1 : 0)) / order.length;

  return (
    <div className="study">
      <header className="study-bar">
        <button className="study-close" aria-label="Stop and leave" onClick={() => navigate(exitTo)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
        <div
          className="progress study-progress"
          role="progressbar"
          aria-label="Questions done"
          aria-valuemin={0}
          aria-valuemax={order.length}
          aria-valuenow={index + (answered ? 1 : 0)}
        >
          <div className="progress-fill" style={{ width: `${progress * 100}%` }} />
        </div>
        <span className="stat-pill hearts" title={mode === "quiz" ? "Practice: unlimited hearts" : "Review: unlimited hearts"}>
          <span aria-hidden="true">❤️</span> <span aria-label="unlimited">∞</span>
        </span>
        <span className="xp-pill" aria-label={`${stats.xp} XP this round`}>{stats.xp} XP</span>
      </header>

      <main className="study-main" style={sheetHeight ? { paddingBottom: sheetHeight + 24 } : undefined}>
        <div className="study-meta">
          <span>{index + 1} of {order.length}</span>
          {inARow >= 2 && (
            <span className="combo" key={inARow}>
              <span aria-hidden="true">🔥</span> {inARow} in a row
            </span>
          )}
        </div>
        <h1 className="study-prompt">{question.prompt}</h1>

        {(question.type === "mcq" || question.type === "true_false") && (
          <ol className={question.type === "true_false" ? "answers answers-tf" : "answers"}>
            {question.choices.map((choice, i) => {
              let state = "";
              if (feedback) {
                if (choice === question.answer) state = "is-right";
                else if (choice === feedback.given) state = "is-wrong";
                else state = "is-dim";
              }
              return (
                <li key={choice}>
                  <button className={`answer ${state}`} disabled={answered || sending} onClick={() => void submit(choice)}>
                    <span className="answer-key" aria-hidden="true">{i + 1}</span>
                    <span>{choice}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}

        {(question.type === "fill" || question.type === "short") && (
          <TypedAnswer
            key={question.id}
            long={question.type === "short"}
            value={typed}
            onChange={setTyped}
            locked={answered || selfGrading !== null}
            sending={sending}
            feedback={feedback}
            onSubmit={() => void submit(typed)}
          />
        )}

        {selfGrading && (
          <section className="self-grade" aria-label="Grade yourself">
            {selfGrading.reason && <p className="self-grade-reason">{selfGrading.reason}</p>}
            <p className="self-grade-title">Compare with the model answer</p>
            <p className="self-grade-answer">{question.answer}</p>
            {question.acceptedAnswers.length > 0 && (
              <p className="muted self-grade-points">Key points: {question.acceptedAnswers.join(" · ")}</p>
            )}
            <div className="self-grade-actions">
              <button className="btn btn-quiet" disabled={sending} onClick={() => void submit(typed, true)}>I got it</button>
              <button className="btn btn-quiet" disabled={sending} onClick={() => void submit(typed, false)}>I missed it</button>
            </div>
          </section>
        )}

        {error && <p className="form-error" role="alert">{error}</p>}
      </main>

      {feedback && (
        <section ref={sheetRef} className={feedback.correct ? "feedback feedback-right" : "feedback feedback-wrong"} aria-live="assertive">
          <div className="feedback-inner">
            <div className="feedback-text">
              <p className="feedback-title">
                {feedback.correct ? (
                  <>Nice! <span className="feedback-xp">+{feedback.xp} XP</span></>
                ) : (
                  "Not quite"
                )}
              </p>
              {feedback.nextDue && <p className="feedback-when">You'll see this again {untilText(feedback.nextDue)}.</p>}
              {feedback.correct && feedback.aiFeedback && <p className="feedback-ai">{feedback.aiFeedback}</p>}
              {!feedback.correct && (
                <div className="feedback-body">
                  {feedback.aiFeedback && <p className="feedback-ai">{feedback.aiFeedback}</p>}
                  <p><span className="feedback-label">Answer:</span> {question.answer}</p>
                  {question.explanation && explained?.status !== "done" && <p>{question.explanation}</p>}
                  {question.sourceQuote && <blockquote className="source-quote">{question.sourceQuote}</blockquote>}
                  {explained?.status === "done" && <p className="feedback-more">{explained.text}</p>}
                  {/* Holds the explanation's space while it loads, so the sheet grows once, on the tap. */}
                  {explained?.status === "loading" && <p className="feedback-more feedback-more-loading" role="status">Explaining…</p>}
                  {explained?.status === "error" && <p className="form-error" role="alert">{explained.text}</p>}
                  {feedback.overrule?.status === "error" && <p className="form-error" role="alert">Couldn't change that answer. Try again.</p>}
                </div>
              )}
              {!feedback.correct && ((canExplain && (!explained || explained.status === "error")) || feedback.overrule) && (
                <div className="feedback-actions">
                  {canExplain && (!explained || explained.status === "error") && (
                    <button className="btn btn-sm btn-quiet" onClick={() => void explainMore()}>Explain more</button>
                  )}
                  {feedback.overrule && (
                    <button className="btn btn-sm btn-quiet" disabled={feedback.overrule.status === "sending"} onClick={() => void overrule()}>
                      I was right
                    </button>
                  )}
                </div>
              )}
            </div>
            <button ref={continueRef} className="btn btn-primary btn-lg feedback-next" disabled={feedback.overrule?.status === "sending"} onClick={next}>
              {index + 1 < order.length ? "Continue" : "See results"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function TypedAnswer({
  long,
  value,
  onChange,
  locked,
  sending,
  feedback,
  onSubmit,
}: {
  long: boolean;
  value: string;
  onChange: (v: string) => void;
  locked: boolean;
  sending: boolean;
  feedback: Feedback | null;
  onSubmit: () => void;
}) {
  function submit(e: FormEvent) {
    e.preventDefault();
    if (value.trim() && !locked) onSubmit();
  }
  const state = feedback ? (feedback.correct ? "is-right" : "is-wrong") : "";
  return (
    <form className="typed" onSubmit={submit} aria-busy={sending}>
      <label className="sr-only" htmlFor="typed-answer">Your answer</label>
      {long ? (
        <textarea
          id="typed-answer"
          className={`typed-input ${state}`}
          rows={4}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          readOnly={locked || sending}
          placeholder="Write your answer"
          autoFocus
        />
      ) : (
        <input
          id="typed-answer"
          className={`typed-input ${state}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          readOnly={locked || sending}
          placeholder="Type the missing word"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          autoFocus
        />
      )}
      {!locked && (
        <button className="btn btn-primary btn-lg" disabled={!value.trim() || sending}>{sending && long ? "Checking…" : "Check"}</button>
      )}
    </form>
  );
}

function Results({
  mode,
  title,
  total,
  stats,
  exitTo,
  exitLabel,
  onAgain,
  onRetryMissed,
  missedCount,
}: {
  mode: "quiz" | "review";
  title: string;
  total: number;
  stats: { correct: number; xp: number; best: number };
  exitTo: string;
  exitLabel: string;
  onAgain?: () => void;
  onRetryMissed?: () => void;
  missedCount: number;
}) {
  const ratio = total ? stats.correct / total : 0;
  const headline = ratio === 1 ? "Perfect round!" : ratio >= 0.7 ? "Nice work!" : ratio >= 0.4 ? "Getting there" : "Keep at it";
  return (
    <main className="results">
      <PixelGlow className="results-glow" fade />
      <div className="results-inner">
        <p className="results-kicker">{mode === "quiz" ? title : `${title} done`}</p>
        <h1 className="display results-title">{headline}</h1>
        <div className="results-stats">
          <div className="result-stat">
            <span className="result-value">{stats.correct}/{total}</span>
            <span className="result-label">correct</span>
          </div>
          <div className="result-stat">
            <span className="result-value result-xp">+{stats.xp}</span>
            <span className="result-label">XP earned</span>
          </div>
          <div className="result-stat">
            <span className="result-value"><span aria-hidden="true">🔥</span> {stats.best}</span>
            <span className="result-label">best combo</span>
          </div>
        </div>
        <div className="results-actions">
          {onRetryMissed && <button className="btn btn-primary btn-lg" onClick={onRetryMissed}>Retry missed questions ({missedCount})</button>}
          {onAgain && <button className={onRetryMissed ? "btn btn-quiet btn-lg" : "btn btn-primary btn-lg"} onClick={onAgain}>Play again</button>}
          <Link className={onAgain ? "btn btn-quiet btn-lg" : "btn btn-primary btn-lg"} to={exitTo}>
            {exitLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}

export function Quiz() {
  const { id } = useParams();
  const [data, setData] = useState<DeckDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<DeckDetail>("GET", `/api/decks/${id}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load this deck."));
  }, [id]);

  const questions = useMemo(() => data?.questions.filter((q) => !q.flagged) ?? [], [data]);

  if (error) {
    return (
      <main className="page page-narrow state-page">
        <p className="form-error" role="alert">{error}</p>
        <Link className="btn btn-primary" to="/">Back to home</Link>
      </main>
    );
  }
  if (!data) return <div className="study" aria-busy="true" aria-label="Loading" />;
  if (questions.length === 0) {
    return (
      <main className="page page-narrow state-page">
        <p>Every question in this deck is flagged, so there's nothing to play.</p>
        <Link className="btn btn-primary" to={`/decks/${id}`}>Back to deck</Link>
      </main>
    );
  }
  return <StudySession questions={questions} mode="quiz" title={data.deck.title} exitTo={`/decks/${id}`} exitLabel="Back to deck" />;
}
