import type { Standing } from "../../server/room.ts";

const medals = ["🥇", "🥈", "🥉"];

export function Medal({ rank }: { rank: number }) {
  return (
    <span className="medal" aria-label={`Place ${rank}`}>
      {medals[rank - 1] ?? rank}
    </span>
  );
}

/** The answer tiles: buttons on a phone, a read-out on the host screen; after the reveal, the right one lights up. */
export function LiveTiles({
  choices,
  trueFalse,
  answer,
  counts,
  picked,
  onPick,
}: {
  choices: string[];
  trueFalse: boolean;
  answer?: string;
  counts?: Record<string, number>;
  picked?: string | null;
  onPick?: (choice: string) => void;
}) {
  return (
    <ol className={trueFalse ? "answers answers-tf live-tiles" : "answers live-tiles"}>
      {choices.map((choice, i) => {
        let state = "";
        if (answer !== undefined) state = choice === answer ? "is-right" : choice === picked ? "is-wrong" : "is-dim";
        else if (picked) state = choice === picked ? "is-picked" : "is-dim";
        return (
          <li key={choice}>
            <button className={`answer ${state}`} disabled={!onPick || Boolean(picked) || answer !== undefined} onClick={() => onPick?.(choice)}>
              <span className="answer-key" aria-hidden="true">{i + 1}</span>
              <span className="live-tile-text">{choice}</span>
              {counts && (
                <span className="live-count" aria-label={`${counts[choice] ?? 0} picked this`}>
                  {counts[choice] ?? 0}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function LiveBoard({ rows, me }: { rows: Standing[]; me?: string }) {
  return (
    <ol className="live-board">
      {rows.map((r) => (
        <li key={r.id} className={`live-board-row${r.nickname === me ? " is-me" : ""}${r.out ? " is-out" : ""}`}>
          <span className="live-board-rank">{r.rank}</span>
          <span className="live-board-name">{r.nickname}</span>
          {r.lives !== undefined && (
            <span className="live-board-lives" aria-label={r.out ? "Knocked out" : `${r.lives} ${r.lives === 1 ? "life" : "lives"} left`}>
              {r.out ? "Out" : "❤️".repeat(r.lives)}
            </span>
          )}
          <span className="live-board-score">{r.score.toLocaleString("en")}</span>
        </li>
      ))}
    </ol>
  );
}
