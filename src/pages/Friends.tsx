import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, api, type FriendsData } from "../api.ts";
import { Avatar } from "../components/Avatar.tsx";
import { useProfile } from "../profile.tsx";

export function Friends() {
  const profile = useProfile();
  const [data, setData] = useState<FriendsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nickname, setNickname] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    api<FriendsData>("GET", "/api/friends")
      .then(setData)
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "Couldn't load your friends."));
  }, []);
  useEffect(load, [load]);

  async function act(run: () => Promise<unknown>, success?: string) {
    setBusy(true);
    setNotice(null);
    try {
      await run();
      if (success) setNotice({ kind: "ok", text: success });
      load();
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof ApiError ? err.message : "That didn't work. Try again." });
    } finally {
      setBusy(false);
    }
  }

  function send(e: FormEvent) {
    e.preventDefault();
    const name = nickname.trim();
    if (!name) return;
    void act(async () => {
      const res = await api<{ friends: boolean; nickname: string }>("POST", "/api/friends", { nickname: name });
      setNickname("");
      setNotice({ kind: "ok", text: res.friends ? `You and ${res.nickname} are now friends.` : `Request sent to ${res.nickname}.` });
    });
  }

  return (
    <main className="page page-narrow friends-page">
      <h1 className="page-title">Friends</h1>
      <p className="muted friends-lede">
        Friends see each other on the weekly leaderboard and can share decks. Your nickname is <strong>{profile.nickname}</strong>.
      </p>

      <form className="add-friend" onSubmit={send}>
        <label className="field">
          <span>Add a friend by nickname</span>
          <span className="add-friend-row">
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="Their nickname"
              maxLength={16}
              autoComplete="off"
            />
            <button className="btn btn-primary" disabled={busy || !nickname.trim()}>Send request</button>
          </span>
        </label>
        {notice && (
          <p className={notice.kind === "ok" ? "form-ok" : "form-error"} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </p>
        )}
      </form>

      {loadError ? (
        <div className="state-page">
          <p className="form-error" role="alert">{loadError}</p>
          <button className="btn btn-primary" onClick={load}>Try again</button>
        </div>
      ) : !data ? (
        <div className="skeleton skeleton-list" aria-busy="true" aria-label="Loading" />
      ) : (
        <>
          {data.incoming.length > 0 && (
            <section className="friend-section" aria-labelledby="incoming-title">
              <h2 id="incoming-title" className="section-title">Requests</h2>
              <ul className="people">
                {data.incoming.map((p) => (
                  <li key={p.id} className="person">
                    <Avatar name={p.nickname} />
                    <span className="person-name">{p.nickname}</span>
                    <span className="person-actions">
                      <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => void act(() => api("POST", `/api/friends/${p.id}/accept`), `You and ${p.nickname} are now friends.`)}>
                        Accept
                      </button>
                      <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void act(() => api("DELETE", `/api/friends/${p.id}`))}>
                        Decline
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="friend-section" aria-labelledby="friends-title">
            <h2 id="friends-title" className="section-title">Your friends</h2>
            {data.friends.length === 0 ? (
              <div className="empty">
                <span className="empty-emoji" aria-hidden="true">👋</span>
                <p>No friends yet. Ask someone on your Wi-Fi for their Omzig nickname and add them above.</p>
              </div>
            ) : (
              <ul className="people">
                {data.friends.map((f) => (
                  <li key={f.id} className="person">
                    <Avatar name={f.nickname} />
                    <span className="person-main">
                      <span className="person-name">{f.nickname}</span>
                      <span className="person-meta">
                        {f.xp} XP total · <span aria-hidden="true">🔥</span> {f.streak} day streak
                      </span>
                    </span>
                    <span className="person-actions">
                      {confirming === f.id ? (
                        <>
                          <button
                            className="btn btn-danger btn-sm"
                            disabled={busy}
                            onClick={() => {
                              setConfirming(null);
                              void act(() => api("DELETE", `/api/friends/${f.id}`), `Removed ${f.nickname}. Decks you shared with each other are private again.`);
                            }}
                          >
                            Remove
                          </button>
                          <button className="btn btn-quiet btn-sm" onClick={() => setConfirming(null)}>
                            Keep
                          </button>
                        </>
                      ) : (
                        <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => setConfirming(f.id)} aria-label={`Remove ${f.nickname}`}>
                          Remove
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.outgoing.length > 0 && (
            <section className="friend-section" aria-labelledby="outgoing-title">
              <h2 id="outgoing-title" className="section-title">Waiting for them</h2>
              <ul className="people">
                {data.outgoing.map((p) => (
                  <li key={p.id} className="person">
                    <Avatar name={p.nickname} />
                    <span className="person-main">
                      <span className="person-name">{p.nickname}</span>
                      <span className="person-meta">Request sent</span>
                    </span>
                    <span className="person-actions">
                      <button className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void act(() => api("DELETE", `/api/friends/${p.id}`))}>
                        Cancel
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
