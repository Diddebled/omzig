import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, api, getAdminToken, setAdminToken, type AdminData } from "../api.ts";
import { Avatar } from "../components/Avatar.tsx";
import { useProfile } from "../profile.tsx";
import { agoText } from "../when.ts";

const visibilityLabel = { private: "Private", friends: "Chosen friends", everyone: "Everyone" } as const;

function usdText(usd: number) {
  if (usd === 0) return "$0";
  return usd < 0.01 ? "under 1¢" : `$${usd.toFixed(2)}`;
}

export function Admin() {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loggedIn, setLoggedIn] = useState(Boolean(getAdminToken()));
  const loggedOut = useCallback(() => setLoggedIn(false), []);

  const check = useCallback(() => {
    setStatusError(null);
    api<{ available: boolean; admin: boolean }>("GET", "/api/admin/status")
      .then((s) => {
        setAvailable(s.available);
        if (!s.admin && getAdminToken()) setAdminToken(null);
        setLoggedIn(s.admin);
      })
      .catch((err) => setStatusError(err instanceof ApiError && err.status === 0 ? err.message : "Couldn't open the admin page."));
  }, []);
  useEffect(check, [check]);

  if (statusError) {
    return (
      <main className="page page-narrow admin-page state-page">
        <h1 className="page-title">Admin</h1>
        <p className="form-error" role="alert">{statusError}</p>
        <button className="btn btn-primary" onClick={check}>Try again</button>
      </main>
    );
  }
  if (available === null) return <main className="page page-narrow"><div className="skeleton skeleton-list" aria-busy="true" aria-label="Loading" /></main>;
  if (!available) {
    return (
      <main className="page page-narrow admin-page">
        <h1 className="page-title">Admin</h1>
        <div className="empty">
          <span className="empty-emoji" aria-hidden="true">🔐</span>
          <p>There's no admin on this Omzig. Set ADMIN_PASSWORD in the .env file, then restart Omzig.</p>
        </div>
      </main>
    );
  }
  return loggedIn ? <AdminDashboard onLogout={loggedOut} /> : <AdminLogin onLogin={() => setLoggedIn(true)} />;
}

function AdminLogin({ onLogin }: { onLogin: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await api<{ token: string }>("POST", "/api/admin/login", { password });
      setAdminToken(token);
      onLogin();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't log in. Try again.");
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page page-narrow admin-page">
      <div>
        <h1 className="page-title">Admin</h1>
        <p className="muted admin-lede">See every deck and device, and look after AI use. This device stays logged in for 30 days.</p>
      </div>
      <form className="admin-login" onSubmit={submit}>
        <label className="field">
          <span>Admin password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary" disabled={busy || !password}>Log in</button>
      </form>
    </main>
  );
}

function AdminDashboard({ onLogout }: { onLogout: () => void }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const me = useProfile();
  // Shown inside the device's card, next to the button that was pressed.
  const [notice, setNotice] = useState<{ deviceId: number; kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingBlock, setConfirmingBlock] = useState<number | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    api<AdminData>("GET", "/api/admin")
      .then(setData)
      .catch((err) => {
        if (err instanceof ApiError && err.code === "not_admin") {
          setAdminToken(null);
          onLogout();
        } else setLoadError(err instanceof ApiError ? err.message : "Couldn't load the admin page.");
      });
  }, [onLogout]);
  useEffect(load, [load]);

  async function act(deviceId: number, run: () => Promise<unknown>, success: string) {
    setBusy(true);
    setNotice(null);
    setConfirmingBlock(null);
    try {
      await run();
      setNotice({ deviceId, kind: "ok", text: success });
      load();
    } catch (err) {
      setNotice({ deviceId, kind: "error", text: err instanceof ApiError ? err.message : "That didn't work. Try again." });
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api("POST", "/api/admin/logout").catch(() => undefined);
    setAdminToken(null);
    onLogout();
  }

  return (
    <main className="page admin-page">
      <div className="admin-head">
        <h1 className="page-title">Admin</h1>
        <button className="btn btn-quiet btn-sm" onClick={() => void logout()}>Log out</button>
      </div>

      {loadError ? (
        <div className="state-page">
          <p className="form-error" role="alert">{loadError}</p>
          <button className="btn btn-primary" onClick={load}>Try again</button>
        </div>
      ) : !data ? (
        <div className="skeleton skeleton-list" aria-busy="true" aria-label="Loading" />
      ) : (
        <>
          <section className="friend-section" aria-labelledby="ai-title">
            <h2 id="ai-title" className="section-title">AI today</h2>
            <div className="results-stats admin-stats">
              <div className="result-stat">
                <span className="result-value">{data.aiToday.calls}</span>
                <span className="result-label">{data.aiToday.calls === 1 ? "call" : "calls"}</span>
              </div>
              <div className="result-stat">
                <span className="result-value">{(data.aiToday.inputTokens + data.aiToday.outputTokens).toLocaleString("en")}</span>
                <span className="result-label">tokens</span>
              </div>
              <div className="result-stat">
                <span className="result-value">{usdText(data.aiToday.usd)}</span>
                <span className="result-label">estimated spend</span>
              </div>
            </div>
          </section>

          <section className="friend-section" aria-labelledby="devices-title">
            <h2 id="devices-title" className="section-title">Devices</h2>
            <ul className="people">
              {data.devices.map((d) => (
                <li key={d.id} className="person admin-device">
                  <Avatar name={d.nickname} />
                  <span className="person-main">
                    <span className="person-name">
                      {d.nickname}
                      {d.id === me.id && <span className="admin-badge admin-badge-me">This device</span>}
                      {d.aiBlocked && <span className="admin-badge">AI blocked</span>}
                      {!d.aiBlocked && d.aiToday.limitReached && <span className="admin-badge admin-badge-wait">Limit reached</span>}
                    </span>
                    <span className="person-meta">
                      {d.xp} XP · <span aria-hidden="true">🔥</span> {d.streak} · active {agoText(d.lastSeenAt)} · AI today: {d.aiToday.calls}{" "}
                      {d.aiToday.calls === 1 ? "call" : "calls"}
                    </span>
                    {d.recoveryCode && (
                      <span className="person-meta">
                        Recovery code <code className="admin-code">{d.recoveryCode}</code>
                      </span>
                    )}
                    {notice?.deviceId === d.id && (
                      <span className={notice.kind === "ok" ? "form-ok admin-notice" : "form-error admin-notice"} role={notice.kind === "error" ? "alert" : "status"}>
                        {notice.text}
                      </span>
                    )}
                  </span>
                  <span className="person-actions">
                    {confirmingBlock === d.id ? (
                      <>
                        <button
                          className="btn btn-danger btn-sm"
                          disabled={busy}
                          onClick={() => void act(d.id, () => api("POST", `/api/admin/devices/${d.id}/block-ai`, { blocked: true }), `${d.nickname} is blocked from AI.`)}
                        >
                          Block {d.nickname}
                        </button>
                        <button className="btn btn-quiet btn-sm" onClick={() => setConfirmingBlock(null)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button
                          className="btn btn-quiet btn-sm"
                          disabled={busy || d.aiBlocked}
                          onClick={() => void act(d.id, () => api("POST", `/api/admin/devices/${d.id}/reset-ai`), `${d.nickname} can use AI again today.`)}
                        >
                          Reset AI limit
                        </button>
                        <button
                          className="btn btn-quiet btn-sm"
                          disabled={busy}
                          onClick={() =>
                            d.aiBlocked
                              ? void act(d.id, () => api("POST", `/api/admin/devices/${d.id}/block-ai`, { blocked: false }), `${d.nickname} can use AI again.`)
                              : setConfirmingBlock(d.id)
                          }
                        >
                          {d.aiBlocked ? "Allow AI" : "Block from AI"}
                        </button>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="friend-section" aria-labelledby="decks-title">
            <h2 id="decks-title" className="section-title">Every deck</h2>
            {data.decks.length === 0 ? (
              <div className="empty">
                <span className="empty-emoji" aria-hidden="true">📚</span>
                <p>No decks yet.</p>
              </div>
            ) : (
              <ul className="deck-list">
                {data.decks.map((deck) => (
                  <li key={deck.id}>
                    <Link className="deck-row" to={`/decks/${deck.id}`}>
                      <span className="deck-main">
                        <span className="deck-title">{deck.title}</span>
                        <span className="deck-meta">
                          by {deck.owner} · {visibilityLabel[deck.visibility]} · {deck.questions} {deck.questions === 1 ? "question" : "questions"}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
