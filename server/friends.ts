import type { Db } from "./db.ts";
import { HttpError } from "./http.ts";
import { localDay, previousDay, weekStart } from "./time.ts";

/** SQL for the streak still alive today: the last answer was today or yesterday. */
const LIVE_STREAK = "CASE WHEN p.last_study_day >= :yesterday THEN p.streak ELSE 0 END";

type Person = { id: number; nickname: string };
type Friend = Person & { xp: number; streak: number };

export type FriendsView = { friends: Friend[]; incoming: Person[]; outgoing: Person[] };

type Link = { requester_id: number; addressee_id: number; status: "pending" | "accepted" };

function linkBetween(db: Db, a: number, b: number): Link | undefined {
  return db
    .prepare(
      `SELECT requester_id, addressee_id, status FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
    )
    .get(a, b, b, a) as Link | undefined;
}

export function friendsView(db: Db, me: number, now: Date): FriendsView {
  const friends = db
    .prepare(
      `SELECT p.id, p.nickname, p.xp, ${LIVE_STREAK} AS streak FROM friendships f
       JOIN profiles p ON p.id = CASE WHEN f.requester_id = :me THEN f.addressee_id ELSE f.requester_id END
       WHERE f.status = 'accepted' AND (f.requester_id = :me OR f.addressee_id = :me)
       ORDER BY p.nickname COLLATE NOCASE`,
    )
    .all({ me, yesterday: previousDay(localDay(now)) }) as Friend[];
  const incoming = db
    .prepare(
      `SELECT p.id, p.nickname FROM friendships f JOIN profiles p ON p.id = f.requester_id
       WHERE f.status = 'pending' AND f.addressee_id = ? ORDER BY f.created_at`,
    )
    .all(me) as Person[];
  const outgoing = db
    .prepare(
      `SELECT p.id, p.nickname FROM friendships f JOIN profiles p ON p.id = f.addressee_id
       WHERE f.status = 'pending' AND f.requester_id = ? ORDER BY f.created_at`,
    )
    .all(me) as Person[];
  return { friends, incoming, outgoing };
}

/** Sends a request, or accepts theirs if they already asked. */
export function requestFriend(db: Db, me: number, nickname: string, now: Date): { friends: boolean; nickname: string } {
  const them = db.prepare("SELECT id, nickname FROM profiles WHERE nickname = ? COLLATE NOCASE").get(nickname.trim()) as Person | undefined;
  if (!them) throw new HttpError(404, "unknown_nickname", `Nobody here goes by "${nickname.trim()}". Check the spelling.`);
  if (them.id === me) throw new HttpError(400, "self_request", "That's you. Pick a friend's nickname.");
  const link = linkBetween(db, me, them.id);
  if (link?.status === "accepted") throw new HttpError(409, "already_friends", "You're already friends.");
  if (link && link.requester_id === me) throw new HttpError(409, "already_requested", "Request already sent. Waiting for them to accept.");
  if (link) {
    acceptFriend(db, me, them.id);
    return { friends: true, nickname: them.nickname };
  }
  db.prepare("INSERT INTO friendships (requester_id, addressee_id, status, created_at) VALUES (?, ?, 'pending', ?)").run(
    me,
    them.id,
    now.toISOString(),
  );
  return { friends: false, nickname: them.nickname };
}

export function acceptFriend(db: Db, me: number, from: number): void {
  const result = db
    .prepare("UPDATE friendships SET status = 'accepted' WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'")
    .run(from, me);
  if (result.changes === 0) throw new HttpError(409, "no_request", "There's no request from them to accept.");
}

/** Declines, cancels or unfriends, whichever applies, and unshares decks between the two. */
export function removeFriend(db: Db, me: number, other: number): void {
  db.exec("BEGIN");
  try {
    db.prepare(
      `DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`,
    ).run(me, other, other, me);
    db.prepare(
      `DELETE FROM deck_shares WHERE (profile_id = :a AND deck_id IN (SELECT id FROM decks WHERE owner_id = :b))
                                  OR (profile_id = :b AND deck_id IN (SELECT id FROM decks WHERE owner_id = :a))`,
    ).run({ a: me, b: other });
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export type LeaderboardRow = { id: number; nickname: string; weekXp: number; streak: number; me: boolean };

/** Me and my friends, ranked by XP earned since Monday (local time). */
export function leaderboard(db: Db, me: number, now: Date): LeaderboardRow[] {
  const rows = db
    .prepare(
      `WITH circle(id) AS (
         SELECT :me
         UNION SELECT CASE WHEN requester_id = :me THEN addressee_id ELSE requester_id END
         FROM friendships WHERE status = 'accepted' AND (requester_id = :me OR addressee_id = :me)
       )
       SELECT p.id, p.nickname, ${LIVE_STREAK} AS streak,
              COALESCE((SELECT SUM(r.xp) FROM reviews r WHERE r.profile_id = p.id AND r.day >= :since), 0) AS week_xp
       FROM circle c JOIN profiles p ON p.id = c.id
       ORDER BY week_xp DESC, streak DESC, p.nickname COLLATE NOCASE`,
    )
    .all({ me, since: weekStart(localDay(now)), yesterday: previousDay(localDay(now)) }) as Array<{ id: number; nickname: string; streak: number; week_xp: number }>;
  return rows.map((r) => ({ id: r.id, nickname: r.nickname, weekXp: r.week_xp, streak: r.streak, me: r.id === me }));
}
