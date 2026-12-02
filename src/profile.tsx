import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, api, getToken, setToken, type Profile } from "./api.ts";

type ProfileState =
  | { status: "loading" }
  | { status: "none" }
  | { status: "ready"; profile: Profile }
  | { status: "error"; message: string };

type ProfileContextValue = {
  state: ProfileState;
  refresh: () => Promise<void>;
  signIn: (token: string, profile: Profile) => void;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ProfileState>({ status: "loading" });

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setState({ status: "none" });
      return;
    }
    try {
      setState({ status: "ready", profile: await api<Profile>("GET", "/api/me") });
    } catch (err) {
      if (err instanceof ApiError && err.code === "no_profile") {
        setToken(null);
        setState({ status: "none" });
      } else {
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
      }
    }
  }, []);

  const signIn = useCallback((token: string, profile: Profile) => {
    setToken(token);
    setState({ status: "ready", profile });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return <ProfileContext.Provider value={{ state, refresh, signIn }}>{children}</ProfileContext.Provider>;
}

export function useProfileContext(): ProfileContextValue {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("useProfileContext must be used inside ProfileProvider");
  return value;
}

/** The signed-in profile. Only call below the onboarding gate. */
export function useProfile(): Profile {
  const { state } = useProfileContext();
  if (state.status !== "ready") throw new Error("useProfile called before a profile exists");
  return state.profile;
}
