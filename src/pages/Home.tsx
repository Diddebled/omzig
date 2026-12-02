import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, api, type DeckSummary, type Home as HomeData, type LeaderboardRow } from "../api.ts";
import { Icon } from "../components/Icon.tsx";
import { PixelGlow } from "../components/PixelGlow.tsx";
import { Avatar } from "../components/Avatar.tsx";

export function Home() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<HomeData>("GET", "/api/home")
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load your home screen."));
  }, []);

  useEffect(load, [load]);

  if (error) {
    return (
      <main className="page page-narrow state-page">
        <img className="pixelated" src="/favicon.png" alt="" width={63} height={57} />
        <p className="form-error" role="alert">{error}</p>
        <button className="btn btn-primary" onClick={load}>Try again</button>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="home" aria-busy="true" aria-label="Loading">
        <section className="hero">
          <PixelGlow className="hero-glow" fade />
          <div className="hero-inner">
            <div className="skeleton skeleton-title" />
            <div className="level-card skeleton-card" />
          </div>
        </section>
      </main>
    );
  }

  const { profile, level, dueCount, decks, leaderboard } = data;
  const mine = decks.filter((d) => d.mine);
  const shared = decks.filter((d) => !d.mine);
  const firstDeck = mine[0] ?? shared[0];

  return (
    <main className="home">
      <section className="hero">
        <PixelGlow className="hero-glow" fade />
        <div className="hero-inner">
          <h1 className="hero-title">Hey {profile.nickname}</h1>
          <div className="level-card">
            <div className="level-row">
              <span className="level-badge">Level {level.level}</span>
              <span className="level-xp">
                {level.needed - level.into} XP to level {level.level + 1}
              </span>
            </div>
            <div
              className="progress"
              role="progressbar"
              aria-label={`Level ${level.level} progress`}
              aria-valuemin={0}
              aria-valuemax={level.needed}
              aria-valuenow={level.into}
            >
              <div className="progress-fill" style={{ width: `${(level.into / level.needed) * 100}%` }} />
            </div>
            <div className="level-stats">
              <span className="xp-pill">{profile.xp} XP</span>
              <span className="streak-note">
                {profile.streak > 0 ? (
                  <>
                    <span aria-hidden="true">🔥</span> {profile.streak} day streak, keep it going
                  </>
                ) : (
                  "Answer one question today to start a streak"
                )}
              </span>
            </div>
          </div>
          {dueCount > 0 ? (
            <Link className="btn btn-primary btn-lg" to="/review">
              Review {dueCount} {dueCount === 1 ? "card" : "cards"}
            </Link>
          ) : firstDeck ? (
            <Link className="btn btn-primary btn-lg hero-cta" to={`/decks/${firstDeck.id}`}>
              <Icon name="play" size={18} /> Play {firstDeck.title}
            </Link>
          ) : (
            <Link className="btn btn-primary btn-lg" to="/create">
              <Icon name="plus" size={18} /> Make your first deck
            </Link>
          )}
        </div>
      </section>

      <section className="library" aria-labelledby="library-title">
        <div className="library-head">
          <h2 id="library-title" className="section-title">Your decks</h2>
          {mine.length > 0 && (
            <Link className="btn btn-primary" to="/create">
              <Icon name="plus" size={18} /> New deck
            </Link>
          )}
        </div>
        {mine.length === 0 ? (
          <div className="empty">
            <img className="pixelated" src="/favicon.png" alt="" width={63} height={57} />
            <p>Drop in notes, a PDF or a photo and Omzig turns it into a quiz.</p>
            <Link className="btn btn-primary" to="/create">
              <Icon name="plus" size={18} /> Make a deck
            </Link>
          </div>
        ) : (
          <DeckList decks={mine} />
        )}
        {shared.length > 0 && (
          <>
            <h2 className="section-title">Shared with you</h2>
            <DeckList decks={shared} />
          </>
        )}
        <Leaderboard rows={leaderboard} />
      </section>
    </main>
  );
}

const visibilityLabel = { private: "Private", friends: "Chosen friends", everyone: "Everyone" } as const;
const visibilityIcon = { private: "lock", friends: "share", everyone: "globe" } as const;

function DeckList({ decks }: { decks: DeckSummary[] }) {
  return (
    <ul className="deck-list">
      {decks.map((deck) => (
        <li key={deck.id}>
          <Link className="deck-row" to={`/decks/${deck.id}`}>
            <span className="deck-main">
              <span className="deck-title">{deck.title}</span>
              <span className="deck-meta">
                {deck.questionCount} {deck.questionCount === 1 ? "question" : "questions"}
                {deck.sourceLabel && <> · {deck.sourceLabel}</>}
                {!deck.mine && <> · by {deck.owner}</>}
              </span>
            </span>
            {deck.mine && (
              <span className="deck-visibility" title={visibilityLabel[deck.visibility]}>
                <Icon name={visibilityIcon[deck.visibility]} size={16} />
                <span>{visibilityLabel[deck.visibility]}</span>
              </span>
            )}
            <span className="deck-chevron">
              <Icon name="chevron" size={18} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Leaderboard({ rows }: { rows: LeaderboardRow[] }) {
  return (
    <section className="leaderboard" aria-labelledby="leaderboard-title">
      <div className="library-head">
        <h2 id="leaderboard-title" className="section-title">This week</h2>
        <Link className="link-button" to="/friends">
          {rows.length > 1 ? "Friends" : "Add friends"}
        </Link>
      </div>
      {rows.length <= 1 ? (
        <div className="empty empty-row">
          <span className="empty-emoji" aria-hidden="true">🏆</span>
          <p>Add friends to race them for the most XP this week.</p>
        </div>
      ) : (
        <>
        {rows.every((r) => r.weekXp === 0) && <p className="muted board-note">Nobody has XP this week yet. Answer a question to take the lead.</p>}
        <ol className="board">
          {rows.map((row, i) => (
            <li key={row.id} className={row.me ? "board-row board-me" : "board-row"}>
              <span className="board-rank">{i + 1}</span>
              <Avatar name={row.nickname} me={row.me} />
              <span className="board-name">
                {row.nickname}
                {row.me && <span className="muted"> (you)</span>}
              </span>
              <span className="board-streak" title={`${row.streak} day streak`}>
                <span aria-hidden="true">🔥</span> {row.streak}
              </span>
              <span className="xp-pill">{row.weekXp} XP</span>
            </li>
          ))}
        </ol>
        </>
      )}
    </section>
  );
}
