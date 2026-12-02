import { createServer } from "node:http";
import { resolve } from "node:path";
import express from "express";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { lanAddresses } from "./lan.ts";

const root = resolve(import.meta.dirname, "..");
const port = Number(process.env.PORT ?? 3000);
const production = process.env.NODE_ENV === "production";

const db = openDb(process.env.OMZIG_DB ? resolve(process.env.OMZIG_DB) : resolve(root, "data/omzig.db"));
const app = createApp({ db, env: process.env, now: () => new Date() });
const httpServer = createServer(app);
app.live.attach(httpServer);

if (production) {
  const dist = resolve(root, "dist");
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(resolve(dist, "index.html")));
} else {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({
    root,
    server: { middlewareMode: true, hmr: { server: httpServer } },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Omzig is running.`);
  console.log(`  This computer: http://localhost:${port}`);
  for (const ip of lanAddresses()) console.log(`  Same Wi-Fi:     http://${ip}:${port}`);
});
