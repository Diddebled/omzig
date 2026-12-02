import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, api, type Question } from "../api.ts";
import { PixelGlow } from "../components/PixelGlow.tsx";
import { untilText } from "../when.ts";
import { StudySession } from "./Quiz.tsx";

type ReviewData = {
  deck: { id: number; title: string } | null;
  questions: Question[];
  dueCount: number;
  newCount: number;
  nextDue: string | null;
};

/** Spaced-repetition review: due cards first, then today's new ones, across every deck or one (`?deck=`). */
export function Review() {
  const [params] = useSearchParams();
  const deckId = params.get("deck");
  const [data, setData] = useState<ReviewData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    api<ReviewData>("GET", deckId ? `/api/review?deck=${encodeURIComponent(deckId)}` : "/api/review")
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Couldn't load your review."));
  }, [deckId]);

  const exitTo = data?.deck ? `/decks/${data.deck.id}` : "/";
  const exitLabel = data?.deck ? "Back to deck" : "Back home";

  if (error) {
    return (
      <main className="page page-narrow state-page">
        <p className="form-error" role="alert">{error}</p>
        <Link className="btn btn-primary" to="/">Back to home</Link>
      </main>
    );
  }
  if (!data) return <div className="study" aria-busy="true" aria-label="Loading" />;

  if (data.questions.length === 0) {
    return (
      <main className="results">
        <PixelGlow className="results-glow" fade />
        <div className="results-inner">
          <p className="results-kicker">{data.deck ? data.deck.title : "Review"}</p>
          <h1 className="display results-title">All caught up</h1>
          <p className="caught-up-note">
            {data.nextDue
              ? `Your next card is due ${untilText(data.nextDue)}.`
              : data.deck
                ? "This deck has nothing left to review today."
                : "Make or open a deck to start reviewing."}
          </p>
          <div className="results-actions">
            <Link className="btn btn-primary btn-lg" to={exitTo}>{exitLabel}</Link>
            {data.deck && (
              <Link className="btn btn-quiet btn-lg" to={`/decks/${data.deck.id}/quiz`}>Practise with a quiz</Link>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <StudySession
      questions={data.questions}
      mode="review"
      title={data.deck ? data.deck.title : "Review"}
      exitTo={exitTo}
      exitLabel={exitLabel}
    />
  );
}
