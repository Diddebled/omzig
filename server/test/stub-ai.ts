import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach } from "vitest";

const closers: Array<() => void> = [];
afterEach(() => {
  while (closers.length) closers.pop()!();
});

export type SeenRequest = { auth?: string; body: Record<string, unknown> };

/**
 * A local OpenAI-compatible endpoint at `<base>/v1/chat/completions` that answers with each of
 * `contents` in turn (the last one repeats). Other paths serve `pages[path]` as HTML.
 */
export async function stubAi(
  contents: string[],
  options: { usage?: { prompt_tokens: number; completion_tokens: number }; pages?: Record<string, string>; delayMs?: number } = {},
) {
  const seen: SeenRequest[] = [];
  const server = createServer(async (req: IncomingMessage, res) => {
    const page = options.pages?.[req.url ?? ""];
    if (page !== undefined) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
      return;
    }
    if (req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
    const content = contents[Math.min(seen.length - 1, contents.length - 1)];
    const usage = options.usage ?? { prompt_tokens: 100, completion_tokens: 20 };
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    if (res.destroyed) return;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => server.close());
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { seen, origin, env: { AI_BASE_URL: `${origin}/v1`, AI_API_KEY: "test-key", AI_MODEL: "flash-test" } };
}
