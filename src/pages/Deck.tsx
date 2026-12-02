import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, api, type DeckDetail, type FriendsData, type Question } from "../api.ts";
import { Icon } from "../components/Icon.tsx";

const typeLabel = { mcq: "Multiple choice", true_false: "True or false", fill: "Fill in the blank", short: "Short answer" } as const;

const visibilityOptions = [
  { value: "private", label: "Private", icon: "lock", note: "Only you" },
  { value: "friends", label: "Chosen friends", icon: "share", note: "Friends you pick" },
  { value: "everyone", label: "Everyone", icon: "globe", note: "Anyone using this Omzig" },
] as const;

export function Deck() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<DeckDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api<DeckDetail>("GET", `/api/decks/${id}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load this deck."));
  }, [id]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "ok" ? 2200 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  async function act(run: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setToast(null);
    try {
      await run();
      if (done) setToast({ kind: "ok", text: done });
    } catch (err) {
      setToast({ kind: "error", text: err instanceof ApiError ? err.message : "That didn't work. Try again." });
    } finally {
      setBusy(false);
    }
  }

  const change = (body: object) => act(async () => setData(await api<DeckDetail>("PATCH", `/api/decks/${id}`, body)), "Sharing saved");

  if (error) {
    return (
      <main className="page page-narrow state-page">
        <img className="pixelated" src="/favicon.png" alt="" width={63} height={57} />
        <p className="form-error" role="alert">{error}</p>
        <Link className="btn btn-primary" to="/">Back to home</Link>
      </main>
    );
  }
  if (!data) return <main className="page" aria-busy="true" aria-label="Loading"><div className="skeleton skeleton-list" /></main>;

  const { deck, questions } = data;
  const studyable = questions.filter((q) => !q.flagged).length;
  const flaggedCount = questions.length - studyable;

  return (
    <main className="page deck-page">
      <header className="deck-head">
        <Link className="back-link" to="/">
          <span className="back-chevron"><Icon name="chevron" size={16} /></span> Home
        </Link>
        <h1 className="page-title">{deck.title}</h1>
        <p className="muted deck-head-meta">
          {studyable} {studyable === 1 ? "question" : "questions"}
          {flaggedCount > 0 && <> · {flaggedCount} flagged</>}
          {deck.sourceLabel && <> · {deck.sourceLabel}</>}
          {!deck.mine && <> · by {deck.owner}</>}
        </p>
        <div className="deck-actions">
          {studyable > 0 ? (
            <Link className="btn btn-primary btn-lg" to={`/decks/${deck.id}/quiz`}>
              <Icon name="play" size={18} /> Play quiz
            </Link>
          ) : (
            <button className="btn btn-primary btn-lg" disabled title="Every question is flagged. Unflag one to play.">
              <Icon name="play" size={18} /> Play quiz
            </button>
          )}
          <Link className="btn btn-quiet" to={`/review?deck=${deck.id}`}>Review</Link>
          <Link className="btn btn-quiet" to={`/live?deck=${deck.id}`}>Host live</Link>
        </div>
      </header>

      <div className="toast-slot" aria-live="polite">
        {toast && <p className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>{toast.text}</p>}
      </div>

      {deck.canEdit && (
        <Sharing deck={deck} busy={busy} onChange={change} />
      )}

      <section className="deck-section" aria-labelledby="questions-title">
        <h2 id="questions-title" className="section-title">Questions</h2>
        {questions.length === 0 ? (
          <div className="empty"><p>This deck has no questions left.</p></div>
        ) : (
          <ol className="question-list">
            {questions.map((q, i) => (
              <QuestionCard
                key={q.id}
                index={i + 1}
                question={q}
                canEdit={deck.canEdit}
                busy={busy}
                onFlag={(flagged) => act(async () => { await api("PATCH", `/api/questions/${q.id}`, { flagged }); load(); }, flagged ? "Flagged. It's left out of study." : "Unflagged")}
                onDelete={() => act(async () => { await api("DELETE", `/api/questions/${q.id}`); load(); }, "Question deleted")}
              />
            ))}
          </ol>
        )}
      </section>

      {deck.canEdit && (
        <DangerZone
          busy={busy}
          onDelete={() => act(async () => { await api("DELETE", `/api/decks/${deck.id}`); navigate("/"); })}
        />
      )}
    </main>
  );
}

function Sharing({ deck, busy, onChange }: { deck: DeckDetail["deck"]; busy: boolean; onChange: (body: object) => void }) {
  const [friends, setFriends] = useState<FriendsData["friends"] | null>(null);
  useEffect(() => {
    api<FriendsData>("GET", "/api/friends").then((f) => setFriends(f.friends)).catch(() => setFriends([]));
  }, []);
  const shared = new Set(deck.sharedWith ?? []);

  return (
    <section className="deck-section sharing" aria-labelledby="sharing-title">
      <h2 id="sharing-title" className="section-title">Who can see it</h2>
      <div className="segmented" role="radiogroup" aria-label="Deck visibility">
        {visibilityOptions.map((o) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={deck.visibility === o.value}
            className="segment"
            disabled={busy}
            onClick={() => deck.visibility !== o.value && onChange({ visibility: o.value })}
          >
            <Icon name={o.icon} size={18} />
            <span className="segment-label">{o.label}</span>
            <span className="segment-note">{o.note}</span>
          </button>
        ))}
      </div>
      {deck.visibility === "friends" &&
        (friends === null ? null : friends.length === 0 ? (
          <p className="muted">
            You have no friends to share with yet. <Link to="/friends">Add a friend</Link> first.
          </p>
        ) : (
          <fieldset className="share-picks">
            <legend>Share with</legend>
            {friends.map((f) => (
              <label key={f.id} className="share-pick">
                <input
                  type="checkbox"
                  checked={shared.has(f.id)}
                  disabled={busy}
                  onChange={(e) => {
                    const next = new Set(shared);
                    if (e.target.checked) next.add(f.id);
                    else next.delete(f.id);
                    onChange({ visibility: "friends", sharedWith: [...next] });
                  }}
                />
                <span>{f.nickname}</span>
              </label>
            ))}
          </fieldset>
        ))}
      {deck.visibility === "friends" && shared.size === 0 && friends && friends.length > 0 && (
        <p className="muted share-hint">Tick a friend to share. Until then it stays private.</p>
      )}
    </section>
  );
}

function QuestionCard({
  index,
  question: q,
  canEdit,
  busy,
  onFlag,
  onDelete,
}: {
  index: number;
  question: Question;
  canEdit: boolean;
  busy: boolean;
  onFlag: (flagged: boolean) => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className={q.flagged ? "question-card flagged" : "question-card"}>
      <div className="question-top">
        <span className="question-type">
          {index}. {typeLabel[q.type]}
        </span>
        {q.flagged && <span className="flag-badge">Flagged, left out of study</span>}
      </div>
      <p className="question-prompt">{q.prompt}</p>
      {q.type === "mcq" && (
        <ul className="choice-preview">
          {q.choices.map((c) => (
            <li key={c} className={c === q.answer ? "is-answer" : undefined}>{c}</li>
          ))}
        </ul>
      )}
      {q.type !== "mcq" && (
        <p className="question-answer">
          <span className="muted">Answer:</span> {q.answer}
        </p>
      )}
      {q.explanation && <p className="question-explanation">{q.explanation}</p>}
      {canEdit && (
        <div className="question-tools">
          {confirming ? (
            <>
              <button className="btn btn-danger btn-sm" disabled={busy} onClick={onDelete}>Delete question</button>
              <button className="btn btn-quiet btn-sm" onClick={() => setConfirming(false)}>Keep</button>
            </>
          ) : (
            <>
              <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => onFlag(!q.flagged)}>
                {q.flagged ? "Unflag" : "Flag"}
              </button>
              <button className="btn btn-quiet btn-sm tool-delete" disabled={busy} onClick={() => setConfirming(true)}>Delete</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function DangerZone({ busy, onDelete }: { busy: boolean; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="danger-zone" aria-label="Delete deck">
      {confirming ? (
        <>
          <p>Delete this deck for everyone? Review progress on it goes too.</p>
          <div className="question-tools">
            <button className="btn btn-danger" disabled={busy} onClick={onDelete}>Delete deck</button>
            <button className="btn btn-quiet" onClick={() => setConfirming(false)}>Keep it</button>
          </div>
        </>
      ) : (
        <button className="link-button danger-link" onClick={() => setConfirming(true)}>Delete this deck</button>
      )}
    </section>
  );
}
