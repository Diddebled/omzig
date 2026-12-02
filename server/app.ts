import express from "express";
import { z } from "zod";
import type { Db } from "./db.ts";
import { HttpError, errorHandler, parseBody, route } from "./http.ts";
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

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, ai: { configured: Boolean(env.AI_BASE_URL && env.AI_MODEL && env.AI_API_KEY) } });
  });

  app.post(
    "/api/profiles",
    route((req, res) => {
      const { nickname } = parseBody(z.object({ nickname: nicknameSchema }), req.body);
      const row = createProfile(db, nickname, now());
      res.status(201).json({ token: row.token, profile: profileView(row) });
    }),
  );

  app.post(
    "/api/profiles/restore",
    route((req, res) => {
      const { code } = parseBody(z.object({ code: z.string() }), req.body);
      const row = findByRecoveryCode(db, code);
      if (!row) throw new HttpError(404, "unknown_code", "No profile has that recovery code. Check it and try again.");
      res.json({ token: row.token, profile: profileView(row) });
    }),
  );

  app.get(
    "/api/me",
    route((req, res) => {
      res.json(profileView(requireProfile(req)));
    }),
  );

  app.patch(
    "/api/me",
    route((req, res) => {
      const profile = requireProfile(req);
      const { nickname } = parseBody(z.object({ nickname: nicknameSchema }), req.body);
      res.json(profileView(renameProfile(db, profile.id, nickname)));
    }),
  );

  app.use("/api", (_req, _res, next) => next(new HttpError(404, "not_found", "No such API route")));
  app.use(errorHandler);
  return app;
}
