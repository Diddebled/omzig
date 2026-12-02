import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Onboarding } from "./pages/Onboarding.tsx";
import { ProfileProvider, useProfileContext } from "./profile.tsx";

function Gate() {
  const { state, refresh } = useProfileContext();
  if (state.status === "loading") return <div className="page-loading" aria-busy="true" />;
  if (state.status === "error")
    return (
      <main className="onboarding">
        <p className="form-error">{state.message}</p>
        <button className="btn btn-primary" onClick={() => void refresh()}>Try again</button>
      </main>
    );
  if (state.status === "none") return <Onboarding />;
  return (
    <Routes>
      <Route path="*" element={<main className="onboarding"><h1 className="display">Hi {state.profile.nickname}</h1></main>} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ProfileProvider>
        <Gate />
      </ProfileProvider>
    </BrowserRouter>
  );
}
