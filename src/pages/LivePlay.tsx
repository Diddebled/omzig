import { useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Icon } from "../components/Icon.tsx";
import { PixelGlow } from "../components/PixelGlow.tsx";
import { useProfile } from "../profile.tsx";
import { ordinal, useLive, useSecondsLeft, type PlayerView, type Send } from "../live.ts";
import { LiveBoard, LiveTiles, Medal } from "./LiveParts.tsx";

const JOINED_KEY = "omzig.live";

/** The game this device last joined, so a phone that slept rejoins without asking again. */
function joinedGame(code: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(JOINED_KEY) ?? "null") as { code: string; nickname: string } | null;
    return saved?.code === code ? saved.nickname : null;
  } catch {
    return null;
  }
}

function rememberGame(code: string, nickname: string) {
  try {
    localStorage.setItem(JOINED_KEY, JSON.stringify({ code, nickname }));
  } catch {
    // Private browsing: the phone just asks for the nickname again after a reload.
  }
}

export function LivePlay() {
  const { code = "" } = useParams();
  const profile = useProfile();
  const [nickname, setNickname] = useState(() => joinedGame(code) ?? profile.nickname);
  // Set once this device asks to join; every reconnect sends the join again.
  const joining = useRef<string | null>(joinedGame(code));
  const live = useLive((send) => {
    if (joining.current) send({ t: "join", code, nickname: joining.current });
  });
  const state = live.state?.role === "player" ? live.state : null;

  function join(e: FormEvent) {
    e.preventDefault();
    const name = nickname.trim();
    if (!name) return;
    joining.current = name;
    rememberGame(code, name);
    live.clearError();
    live.send({ t: "join", code, nickname: name });
  }

  if (!state) {
    const gone = live.error?.code === "room_not_found" || live.error?.code === "game_over" || live.error?.code === "is_host";
    return (
      <main className="live live-phone live-phone-join">
        <PixelGlow className="results-glow" fade />
        <div className="live-phone-card">
          <p className="results-kicker">Game {code}</p>
          <h1 className="display live-phone-title">{gone ? "Can't join" : "Join the game"}</h1>
          {gone ? (
            <>
              <p className="form-error" role="alert">{live.error!.message}</p>
              <Link className="btn btn-primary btn-lg" to="/live">Enter another code</Link>
            </>
          ) : (
            <form className="live-phone-form" onSubmit={join}>
              <label className="field">
                <span>Your name in this game</span>
                <input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={24} autoComplete="nickname" autoFocus />
              </label>
              {live.error && <p className="form-error" role="alert">{live.error.message}</p>}
              <button className="btn btn-primary btn-lg" disabled={!nickname.trim() || live.connection !== "open"}>
                {live.connection === "open" ? "Join" : "Connecting…"}
              </button>
            </form>
          )}
        </div>
      </main>
    );
  }

  const { view } = state;
  return (
    <div className={`live live-phone phase-${view.phase}`}>
      <PhoneBar view={view} connection={live.connection} />
      {live.error && <p className="live-toast form-error" role="alert">{live.error.message}</p>}
      {view.phase === "lobby" && <PhoneLobby view={view} title={state.deckTitle} />}
      {view.phase === "question" && <PhoneQuestion key={view.questionNumber} view={view} receivedAt={state.receivedAt} send={live.send} />}
      {view.phase === "reveal" && <PhoneReveal view={view} receivedAt={state.receivedAt} />}
      {view.phase === "podium" && <PhonePodium view={view} title={state.deckTitle} />}
    </div>
  );
}

function PhoneBar({ view, connection }: { view: PlayerView; connection: string }) {
  return (
    <header className="live-bar live-phone-bar">
      <span className="live-bar-title">{view.me.nickname}</span>
      {connection === "lost" && <span className="live-pill live-pill-warn" role="status">Reconnecting…</span>}
      {view.mode === "survival" && !view.me.spectator && (
        <span className="live-lives" aria-label={view.me.out ? "Knocked out" : `${view.me.lives} ${view.me.lives === 1 ? "life" : "lives"} left`}>
          {view.me.out ? "Out" : "❤️".repeat(view.me.lives)}
        </span>
      )}
      {view.phase !== "lobby" && !view.me.spectator && <span className="live-score">{view.me.score.toLocaleString("en")} pts</span>}
    </header>
  );
}

function PhoneLobby({ view, title }: { view: PlayerView; title: string }) {
  return (
    <main className="live-phone-center">
      <PixelGlow className="results-glow" fade />
      <p className="results-kicker">{title}</p>
      <h1 className="display live-phone-title">{view.me.spectator ? "You're watching" : "You're in!"}</h1>
      <p className="live-phone-note">Look for your name on the big screen. The game starts when the host is ready.</p>
      <p className="live-rules">
        {view.mode === "race"
          ? "Race: right answers score 500, plus up to 500 more for speed."
          : `Survival: you have ${view.lives} ${view.lives === 1 ? "life" : "lives"}. A wrong answer or no answer costs one.`}
      </p>
    </main>
  );
}

function Watching({ out }: { out: boolean }) {
  return <p className="live-watching">{out ? "You're out of lives, so you're watching the rest." : "You joined after the start, so you're watching this game."}</p>;
}

function PhoneQuestion({ view, receivedAt, send }: { view: PlayerView; receivedAt: number; send: Send }) {
  const left = useSecondsLeft(view.endsIn, receivedAt, view.paused);
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const q = view.question!;
  const watching = view.me.spectator || view.me.out;
  const locked = watching || view.answered || picked !== null || view.paused;

  function pick(given: string) {
    if (locked || !given.trim()) return;
    setPicked(given);
    send({ t: "answer", given });
  }

  return (
    <main className="live-phone-main">
      <div className="study-meta">
        <span>Question {view.questionNumber} of {view.questionCount}</span>
        <span className={`live-timer live-timer-sm${left !== null && left <= 5 ? " is-low" : ""}`} role="timer" aria-label={view.paused ? "Paused" : `${left} seconds left`}>
          {view.paused ? "Paused" : left}
        </span>
      </div>
      <h1 className="study-prompt">{q.prompt}</h1>
      {watching && <Watching out={view.me.out} />}
      {view.paused && <p className="live-watching">The host paused the game.</p>}
      {q.type === "fill" ? (
        <form
          className="typed"
          onSubmit={(e) => {
            e.preventDefault();
            pick(typed);
          }}
        >
          <input className="typed-input" value={typed} onChange={(e) => setTyped(e.target.value)} readOnly={locked} placeholder="Type your answer" aria-label="Your answer" autoComplete="off" />
          {!watching && (
            <button className="btn btn-primary btn-lg" disabled={locked || !typed.trim()}>
              Send answer
            </button>
          )}
        </form>
      ) : (
        <LiveTiles choices={q.choices} trueFalse={q.type === "true_false"} picked={picked} onPick={watching || view.paused ? undefined : pick} />
      )}
      {(picked !== null || view.answered) && !watching && (
        <p className="live-locked" role="status">
          <Icon name="lock" size={16} /> Answer locked in. Waiting for the others…
        </p>
      )}
    </main>
  );
}

function PhoneReveal({ view, receivedAt }: { view: PlayerView; receivedAt: number }) {
  const left = useSecondsLeft(view.endsIn, receivedAt, view.paused);
  const r = view.reveal!;
  const rank = view.me.rank;
  const players = view.leaderboard?.length ?? 0;
  const headline = { correct: "Correct!", wrong: "Not quite", missed: "Time's up" } as const;

  return (
    <main className="live-phone-main">
      <section className={`live-verdict live-verdict-${r.result ?? "watch"}`} aria-live="assertive">
        <p className="live-verdict-title">
          {r.result ? headline[r.result] : "The answer"}
          {r.points > 0 && <span className="live-points">+{r.points}</span>}
        </p>
        {r.result !== "correct" && (
          <p className="live-verdict-line">
            {r.result ? "The answer: " : ""}
            <strong>{r.answer}</strong>
          </p>
        )}
        {r.knockedOut ? (
          <p className="live-verdict-line"><span aria-hidden="true">💔</span> That was your last life. You're out, but you can watch the rest.</p>
        ) : r.lostLife ? (
          <p className="live-verdict-line"><span aria-hidden="true">💔</span> You lost a life.</p>
        ) : r.spared ? (
          <p className="live-verdict-line">Everyone left missed it, so nobody is out.</p>
        ) : null}
      </section>
      {r.result === null && <Watching out={view.me.out} />}
      {rank !== null && (
        <p className="live-rank">
          You're <strong>{ordinal(rank)}</strong> of {players}
        </p>
      )}
      <p className="muted live-next">{view.paused ? "The host paused the game." : view.questionNumber === view.questionCount ? `Final results in ${left}…` : `Next question in ${left}…`}</p>
    </main>
  );
}

function PhonePodium({ view, title }: { view: PlayerView; title: string }) {
  const rank = view.me.rank;
  return (
    <main className="results live-phone-podium">
      <PixelGlow className="results-glow" fade />
      <div className="results-inner">
        <p className="results-kicker">{title}</p>
        {rank !== null && <Medal rank={rank} />}
        <h1 className="display results-title">{rank === null ? "Game over" : rank === 1 ? "You won!" : `You came ${ordinal(rank)}`}</h1>
        <LiveBoard rows={view.leaderboard ?? []} me={view.me.nickname} />
        <p className="muted">Live games don't give XP. Study the deck to earn some.</p>
        <Link className="btn btn-primary btn-lg" to="/">Back to Omzig</Link>
      </div>
    </main>
  );
}
