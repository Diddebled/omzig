import { createControl, upstashStore, type ControlEnv } from "../lib/control";

const env = process.env as Partial<ControlEnv> & Record<string, string | undefined>;
const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;

const control =
  url && token && env.CONTROL_PASSWORD && env.SESSION_SECRET && env.AGENT_KEY
    ? createControl({
        store: upstashStore(url, token),
        env: { CONTROL_PASSWORD: env.CONTROL_PASSWORD, SESSION_SECRET: env.SESSION_SECRET, AGENT_KEY: env.AGENT_KEY },
        now: Date.now,
      })
    : null;

async function handle(request: Request) {
  if (!control) {
    return new Response(JSON.stringify({ error: "The control page isn't configured yet (missing env vars)." }), {
      status: 503,
      headers: { "content-type": "application/json" },
    });
  }
  return control.handle(request);
}

export const GET = handle;
export const POST = handle;
