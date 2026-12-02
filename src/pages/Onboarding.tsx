import { useState, type FormEvent } from "react";
import { ApiError, api, type Profile } from "../api.ts";
import { PixelGlow } from "../components/PixelGlow.tsx";
import { useProfileContext } from "../profile.tsx";

type Joined = { token: string; profile: Profile };

export function Onboarding() {
  const { signIn } = useProfileContext();
  const [mode, setMode] = useState<"new" | "restore">("new");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const joined =
        mode === "new"
          ? await api<Joined>("POST", "/api/profiles", { nickname: value })
          : await api<Joined>("POST", "/api/profiles/restore", { code: value });
      signIn(joined.token, joined.profile);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="onboarding">
      <PixelGlow className="onboarding-glow" />
      <img className="onboarding-mark pixelated" src="/favicon.png" alt="" width={84} height={76} />
      <h1 className="display">Get addicted to Omzig</h1>
      <p className="lede">AI quizzes that make studying easy</p>
      <form className="onboarding-form" onSubmit={submit}>
        <label className="field">
          <span>{mode === "new" ? "Nickname" : "Recovery code"}</span>
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={mode === "new" ? "2 to 16 characters" : "K7QM-2XPA"}
            maxLength={mode === "new" ? 16 : 12}
            autoCapitalize={mode === "new" ? "words" : "characters"}
            autoComplete="off"
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-lg" disabled={busy || value.trim().length < 2}>
          {mode === "new" ? "Start learning" : "Restore my progress"}
        </button>
      </form>
      <button
        className="link-button"
        onClick={() => {
          setMode(mode === "new" ? "restore" : "new");
          setValue("");
          setError(null);
        }}
      >
        {mode === "new" ? "Been here before? Use your recovery code" : "New here? Pick a nickname"}
      </button>
    </main>
  );
}
