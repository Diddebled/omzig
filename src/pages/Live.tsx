import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, api, type DeckSummary, type Home } from "../api.ts";

const modes = [
  { value: "race", emoji: "🏁", label: "Race", note: "Fast right answers score most" },
  { value: "survival", emoji: "❤️", label: "Survival", note: "Wrong answers cost a life" },
] as const;

/** Start a live game: join one with its code, or host one from a deck. */
export function Live() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [code, setCode] = useState("");
  const [decks, setDecks] = useState<DeckSummary[] | null>(null);
  const [deckId, setDeckId] = useState<number | null>(Number(params.get("deck")) || null);
  const [mode, setMode] = useState<"race" | "survival">("race");
  const [seconds, setSeconds] = useState(20);
  const [lives, setLives] = useState(3);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Home>("GET", "/api/home")
      .then((home) => {
        setDecks(home.decks);
        setDeckId((id) => id ?? home.decks[0]?.id ?? null);
      })
      .catch(() => setDecks([]));
  }, []);

  function join(e: FormEvent) {
    e.preventDefault();
    if (/^\d{6}$/.test(code)) navigate(`/live/${code}`);
  }

  async function host(e: FormEvent) {
    e.preventDefault();
    if (!deckId) return;
    setBusy(true);
    setError(null);
    try {
      const room = await api<{ code: string }>("POST", "/api/rooms", { deckId, mode, seconds, lives });
      navigate(`/live/host/${room.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't start the game. Try again.");
      setBusy(false);
    }
  }

  return (
    <main className="page page-narrow live-start">
      <div>
        <h1 className="page-title">Play live</h1>
        <p className="muted live-lede">Everyone on the same Wi-Fi plays one deck together. The host's screen shows the questions; phones answer.</p>
      </div>

      <form className="live-join" onSubmit={join}>
        <label className="field">
          <span>Game code</span>
          <input
            className="live-code-input"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="off"
            placeholder="123456"
            aria-describedby="code-hint"
          />
        </label>
        <p id="code-hint" className="muted live-hint">It's on the host's screen.</p>
        <button className="btn btn-primary btn-lg" disabled={code.length !== 6}>Join game</button>
      </form>

      <section className="live-host-form" aria-labelledby="host-title">
        <h2 id="host-title" className="section-title">Host a game</h2>
        {decks === null ? (
          <div className="skeleton skeleton-list" aria-busy="true" aria-label="Loading decks" />
        ) : decks.length === 0 ? (
          <div className="empty">
            <span className="empty-emoji" aria-hidden="true">📚</span>
            <p>Make a deck first, then host it here.</p>
          </div>
        ) : (
          <form className="create-form" onSubmit={host}>
            <label className="field">
              <span>Deck</span>
              <select className="live-select" value={deckId ?? ""} onChange={(e) => setDeckId(Number(e.target.value))}>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                    {d.mine ? "" : ` (by ${d.owner})`}
                  </option>
                ))}
              </select>
            </label>

            <div className="segmented live-modes" role="radiogroup" aria-label="Game mode">
              {modes.map((m) => (
                <button key={m.value} type="button" role="radio" aria-checked={mode === m.value} className="segment" onClick={() => setMode(m.value)}>
                  <span className="live-mode-emoji" aria-hidden="true">{m.emoji}</span>
                  <span className="segment-label">{m.label}</span>
                  <span className="segment-note">{m.note}</span>
                </button>
              ))}
            </div>

            <div className="share-picks" role="radiogroup" aria-label="Time per question">
              <span className="picks-label">Time per question</span>
              {[10, 20, 30].map((n) => (
                <label key={n} className="share-pick">
                  <input type="radio" name="seconds" checked={seconds === n} onChange={() => setSeconds(n)} />
                  {n} seconds
                </label>
              ))}
            </div>

            {mode === "survival" && (
              <div className="share-picks" role="radiogroup" aria-label="Lives">
                <span className="picks-label">Lives</span>
                {[1, 3, 5].map((n) => (
                  <label key={n} className="share-pick">
                    <input type="radio" name="lives" checked={lives === n} onChange={() => setLives(n)} />
                    {n}
                  </label>
                ))}
              </div>
            )}

            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn-primary btn-lg create-submit" disabled={busy || !deckId}>Host game</button>
            <p className="muted create-why">Short answer questions are left out. Live games don't give XP.</p>
          </form>
        )}
      </section>
    </main>
  );
}
