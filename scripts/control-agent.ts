// Runs on the laptop (started at login by a LaunchAgent). Every few seconds it tells the
// control page whether Omzig is running and asks whether it should be, then starts or
// stops the dev server in the tmux session `dev` to match.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { request } from "node:http";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { lanAddresses } from "../server/lan.ts";
import { decide, type Wanted } from "./control/decide.ts";

// Where the Omzig checkout to run lives (and its .env); defaults to the repo this script is in.
const ROOT = process.env.OMZIG_DIR ?? resolve(import.meta.dirname, "..");
try {
  process.loadEnvFile(resolve(ROOT, ".env"));
} catch {
  // No .env: the checks below say what's missing.
}

const CONTROL_URL = process.env.CONTROL_URL?.replace(/\/+$/, "");
const AGENT_KEY = process.env.CONTROL_AGENT_KEY;
const PORT = Number(process.env.PORT ?? 3000);
const IDLE_LIMIT_MS = Number(process.env.CONTROL_IDLE_HOURS ?? 3) * 3600_000;
const SESSION = process.env.CONTROL_TMUX_SESSION ?? "dev";
const TICK_MS = 5000;

if (!CONTROL_URL || !AGENT_KEY) {
  console.error("Set CONTROL_URL and CONTROL_AGENT_KEY in .env, then restart the agent.");
  process.exit(1);
}

const run = promisify(execFile);
let caffeinate: ChildProcess | null = null;
let busyAt = Date.now();

async function sessionExists() {
  try {
    await run("tmux", ["has-session", "-t", SESSION]);
    return true;
  } catch {
    return false;
  }
}

/** Health check on a fresh connection that closes right away, so it never counts as a visitor. */
function healthy(): Promise<boolean> {
  return new Promise((done) => {
    const req = request({ host: "127.0.0.1", port: PORT, path: "/api/health", agent: false, timeout: 2000 }, (res) => {
      res.resume();
      done(res.statusCode === 200);
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => done(false));
    req.end();
  });
}

/** Open connections into the server (phones, laptop tabs, the Vite reload socket). */
async function visitors() {
  try {
    const { stdout } = await run("lsof", ["-nP", `-iTCP:${PORT}`, "-sTCP:ESTABLISHED", "-Fn"]);
    return stdout.split("\n").filter((line) => new RegExp(`^n.*:${PORT}->`).test(line)).length;
  } catch {
    return 0; // lsof exits 1 when it finds nothing
  }
}

function lanUrl() {
  const ip = lanAddresses()[0];
  return ip ? `http://${ip}:${PORT}` : null;
}

async function start() {
  console.log(new Date().toISOString(), "starting Omzig");
  await run("tmux", ["new-session", "-d", "-s", SESSION, "-c", ROOT, "-e", `PORT=${PORT}`, `nub run dev 2>&1 | tee /tmp/omzig-${SESSION}.log`]);
  busyAt = Date.now();
}

async function stop(reason: string) {
  console.log(new Date().toISOString(), `stopping Omzig (${reason})`);
  await run("tmux", ["kill-session", "-t", SESSION]).catch(() => {});
}

/** Keep the laptop from idle-sleeping while Omzig should be on. */
function holdAwake(on: boolean) {
  if (on && !caffeinate) {
    caffeinate = spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" });
    caffeinate.on("exit", () => (caffeinate = null));
  } else if (!on && caffeinate) {
    caffeinate.kill();
  }
}

type Command = { wanted: Wanted; flippedAt: number | null };

async function report(body: { running: boolean; lanUrl: string | null; autoOff: boolean }): Promise<Command> {
  const res = await fetch(`${CONTROL_URL}/api/agent`, {
    method: "POST",
    headers: { authorization: `Bearer ${AGENT_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`control page answered ${res.status}`);
  return (await res.json()) as Command;
}

let pendingAutoOff = false;
let lastFlip: number | null | undefined; // undefined until the first check-in

async function tick() {
  const exists = await sessionExists();
  const running = exists && (await healthy());
  if (!running || (await visitors()) > 0) busyAt = Date.now();

  const { wanted, flippedAt } = await report({ running, lanUrl: running ? lanUrl() : null, autoOff: pendingAutoOff });
  pendingAutoOff = false;
  // A flip made while the agent was down is history, not a command.
  const offRequested = lastFlip !== undefined && flippedAt !== lastFlip && wanted === "off";
  lastFlip = flippedAt;

  const { action, autoOff } = decide({ wanted, offRequested, sessionExists: exists, running, idleMs: Date.now() - busyAt, idleLimitMs: IDLE_LIMIT_MS });
  if (action === "start") await start();
  if (action === "stop") await stop(autoOff ? "idle" : "switched off");
  // Tell the page on the next check-in, so the switch flips to off there too.
  if (autoOff) pendingAutoOff = true;
  holdAwake(wanted === "on" && action !== "stop");
}

console.log(new Date().toISOString(), `control agent up, checking ${CONTROL_URL} every ${TICK_MS / 1000}s`);
for (;;) {
  await tick().catch((err: unknown) => console.error(new Date().toISOString(), err instanceof Error ? err.message : err));
  await new Promise((r) => setTimeout(r, TICK_MS));
}
