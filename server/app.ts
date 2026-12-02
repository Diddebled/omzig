import express from "express";
import { z } from "zod";
import { levelFromXp } from "../shared/level.ts";
import { readAiConfig } from "./ai.ts";
import { recordAnswer } from "./answers.ts";
import type { Db } from "./db.ts";
import { deckDetail, deleteDeck, deleteQuestion, flagQuestion, updateDeck, visibleDecks } from "./decks.ts";
import { acceptFriend, friendsView, leaderboard, removeFriend, requestFriend } from "./friends.ts";
import { HttpError, errorHandler, parseBody, route } from "./http.ts";
import { dueCount, reviewSession } from "./review.ts";
import {
  createProfile,
  findByRecoveryCode,
  loadProfile,
  nicknameSchema,
  profileView,
  renameProfile,
  requireProfile,
} from "./profiles.ts";

export type Env = Record<string, string | undefined>;

export type AppOptions = {
  db: Db;
  env: Env;
  now: () => Date;
};

export function createApp({ db, env, now }: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "2mb" }));
  app.use("/api", loadProfile(db, now));

  const ai = readAiConfig(env);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, ai: { configured: ai.apiKey !== "" } });
  });

  app.post(
    "/api/profiles",
    route((req, res) => {
      const { nickname } = parseBody(z.object({ nickname: nicknameSchema }), req.body);
      const row = createProfile(db, nickname, now());
      res.status(201).json({ token: row.token, profile: profileView(row, now()) });
    }),
  );

  app.post(
    "/api/profiles/restore",
    route((req, res) => {
      const { code } = parseBody(z.object({ code: z.string() }), req.body);
      const row = findByRecoveryCode(db, code);
      if (!row) throw new HttpError(404, "unknown_code", "No profile has that recovery code. Check it and try again.");
      res.json({ token: row.token, profile: profileView(row, now()) });
    }),
  );

  app.get(
    "/api/me",
    route((req, res) => {
      res.json(profileView(requireProfile(req), now()));
    }),
  );

  app.patch(
    "/api/me",
    route((req, res) => {
      const profile = requireProfile(req);
      const { nickname } = parseBody(z.object({ nickname: nicknameSchema }), req.body);
      res.json(profileView(renameProfile(db, profile.id, nickname), now()));
    }),
  );

  app.get(
    "/api/home",
    route((req, res) => {
      const profile = requireProfile(req);
      res.json({
        profile: profileView(profile, now()),
        level: levelFromXp(profile.xp),
        dueCount: dueCount(db, profile.id, now()),
        decks: visibleDecks(db, profile.id),
        leaderboard: leaderboard(db, profile.id, now()),
      });
    }),
  );

  const idParam = (raw: unknown) => {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "invalid_request", "Bad id");
    return id;
  };

  app.get(
    "/api/friends",
    route((req, res) => {
      res.json(friendsView(db, requireProfile(req).id, now()));
    }),
  );

  app.post(
    "/api/friends",
    route((req, res) => {
      const me = requireProfile(req);
      const { nickname } = parseBody(z.object({ nickname: z.string().min(1) }), req.body);
      const result = requestFriend(db, me.id, nickname, now());
      res.status(result.friends ? 200 : 201).json(result);
    }),
  );

  app.post(
    "/api/friends/:id/accept",
    route((req, res) => {
      acceptFriend(db, requireProfile(req).id, idParam(req.params.id));
      res.json({ ok: true });
    }),
  );

  app.delete(
    "/api/friends/:id",
    route((req, res) => {
      removeFriend(db, requireProfile(req).id, idParam(req.params.id));
      res.json({ ok: true });
    }),
  );

  const viewer = (req: Parameters<typeof requireProfile>[0]) => ({ id: requireProfile(req).id });

  app.get(
    "/api/decks/:id",
    route((req, res) => {
      res.json(deckDetail(db, viewer(req), idParam(req.params.id)));
    }),
  );

  app.patch(
    "/api/decks/:id",
    route((req, res) => {
      const who = viewer(req);
      const id = idParam(req.params.id);
      const change = parseBody(
        z.object({
          title: z.string().trim().min(1).max(120).optional(),
          visibility: z.enum(["private", "friends", "everyone"]).optional(),
          sharedWith: z.array(z.number().int().positive()).max(200).optional(),
        }),
        req.body,
      );
      updateDeck(db, who, id, change);
      res.json(deckDetail(db, who, id));
    }),
  );

  app.delete(
    "/api/decks/:id",
    route((req, res) => {
      deleteDeck(db, viewer(req), idParam(req.params.id));
      res.json({ ok: true });
    }),
  );

  app.patch(
    "/api/questions/:id",
    route((req, res) => {
      const { flagged } = parseBody(z.object({ flagged: z.boolean() }), req.body);
      flagQuestion(db, viewer(req), idParam(req.params.id), flagged);
      res.json({ ok: true });
    }),
  );

  app.delete(
    "/api/questions/:id",
    route((req, res) => {
      deleteQuestion(db, viewer(req), idParam(req.params.id));
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/review",
    route((req, res) => {
      const deck = req.query.deck === undefined ? undefined : idParam(req.query.deck);
      res.json(reviewSession(db, requireProfile(req).id, now(), deck));
    }),
  );

  app.post(
    "/api/answers",
    route((req, res) => {
      const profile = requireProfile(req);
      const input = parseBody(
        z.object({
          questionId: z.number().int().positive(),
          mode: z.enum(["quiz", "review"]),
          answer: z.string().max(2000),
          selfGrade: z.boolean().optional(),
          inARow: z.number().int().min(0).max(10000),
        }),
        req.body,
      );
      res.json(recordAnswer(db, profile, input, now()));
    }),
  );

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "not_found", "No such API route")));
  app.use(errorHandler);
  return app;
}
