import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Shell } from "./components/Shell.tsx";
import { Create } from "./pages/Create.tsx";
import { Deck } from "./pages/Deck.tsx";
import { Admin } from "./pages/Admin.tsx";
import { Friends } from "./pages/Friends.tsx";
import { Home } from "./pages/Home.tsx";
import { Quiz } from "./pages/Quiz.tsx";
import { Onboarding } from "./pages/Onboarding.tsx";
import { Review } from "./pages/Review.tsx";
import { Soon } from "./pages/Soon.tsx";
import { Live } from "./pages/Live.tsx";
import { LiveHost } from "./pages/LiveHost.tsx";
import { LivePlay } from "./pages/LivePlay.tsx";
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
      <Route path="decks/:id/quiz" element={<Quiz />} />
      <Route path="review" element={<Review />} />
      <Route path="live/host/:code" element={<LiveHost />} />
      <Route path="live/:code" element={<LivePlay />} />
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="create" element={<Create />} />
        <Route path="live" element={<Live />} />
        <Route path="friends" element={<Friends />} />
        <Route path="admin" element={<Admin />} />
        <Route path="decks/:id" element={<Deck />} />
        <Route path="*" element={<Soon title="Page not found" note="There's nothing at this address." />} />
      </Route>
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
