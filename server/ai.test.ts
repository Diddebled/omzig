import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, test } from "vitest";
import { explainAnswer, generateQuestions, gradeShortAnswer, readAiConfig } from "./ai.ts";

type Seen = { auth?: string; body: Record<string, unknown> };

const servers: Array<() => void> = [];
afterEach(() => {
  while (servers.length) servers.pop()!();
});

/** An OpenAI-compatible stub that replies with each `contents` entry in turn. */
async function stubAi(contents: string[], usage = { prompt_tokens: 100, completion_tokens: 20 }) {
  const seen: Seen[] = [];
  const server = createServer(async (req: IncomingMessage, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
    if (req.url !== "/v1/chat/completions") {
      res.writeHead(404).end();
      return;
    }
    const content = contents[Math.min(seen.length - 1, contents.length - 1)];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(() => server.close());
  const config = readAiConfig({
    AI_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    AI_API_KEY: "test-key",
    AI_MODEL: "flash-test",
  });
  return { seen, config };
}

const drafts = {
  questions: [
    { type: "mcq", prompt: "Pick B", choices: ["A", "B", "C", "D"], answer: "B", accepted_answers: [], explanation: "B.", source_quote: "B is it." },
    { type: "true_false", prompt: "Sky is blue.", choices: ["True", "False"], answer: "True", accepted_answers: [], explanation: "", source_quote: "" },
    { type: "mcq", prompt: "Broken", choices: ["A", "C"], answer: "B", accepted_answers: [], explanation: "", source_quote: "" },
  ],
};

describe("AI client", () => {
  test("generates questions in JSON mode with thinking left on, dropping malformed ones", async () => {
    const { seen, config } = await stubAi([JSON.stringify(drafts)]);
    const result = await generateQuestions({ config }, { material: "Some notes about B.", count: 3, types: ["mcq", "true_false"] });

    expect(result.data.map((q) => q.prompt)).toEqual(["Pick B", "Sky is blue."]);
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.auth).toBe("Bearer test-key");
    expect(seen[0]!.body).toMatchObject({ model: "flash-test", response_format: { type: "json_object" } });
    expect(seen[0]!.body).not.toHaveProperty("reasoning_effort");
    expect(JSON.stringify(seen[0]!.body.messages)).toContain("Some notes about B.");
  });

  test("grading turns thinking off and returns the verdict", async () => {
    const { seen, config } = await stubAi([JSON.stringify({ correct: true, feedback: "You named the key idea." })]);
    const result = await gradeShortAnswer({ config }, { prompt: "Why?", modelAnswer: "Because.", keyPoints: ["cause"], given: "Because of the cause" });
    expect(result.data).toEqual({ correct: true, feedback: "You named the key idea." });
    expect(seen[0]!.body.reasoning_effort).toBe("none");
  });

  test("retries once after bad JSON and counts the tokens of both calls", async () => {
    const { seen, config } = await stubAi(["not json {", JSON.stringify({ explanation: "Because density." })]);
    const result = await explainAnswer({ config }, { prompt: "Why?", answer: "Density", explanation: "", given: "Magnetism" });
    expect(result.data).toEqual({ explanation: "Because density." });
    expect(seen).toHaveLength(2);
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 40 });
  });

  test("gives up with ai_failed after blank content twice, still reporting tokens", async () => {
    const { seen, config } = await stubAi(["   ", "  "]);
    const err = await explainAnswer({ config }, { prompt: "Why?", answer: "Density", explanation: "", given: "x" }).catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: "ai_failed", usage: { inputTokens: 200, outputTokens: 40 } });
    expect(seen).toHaveLength(2);
  });

  test("AI_THINKING=off turns thinking off for generation too", async () => {
    const { seen, config } = await stubAi([JSON.stringify(drafts)]);
    await generateQuestions({ config: { ...config, thinking: "off" } }, { material: "notes", count: 2, types: ["mcq"] });
    expect(seen[0]!.body.reasoning_effort).toBe("none");
  });

  test("without a key it refuses before calling anything", async () => {
    const config = readAiConfig({});
    expect(config).toMatchObject({ baseUrl: "https://api.deepseek.com", model: "deepseek-flash", apiKey: "", thinking: "auto" });
    const err = await gradeShortAnswer({ config }, { prompt: "Why?", modelAnswer: "B", keyPoints: [], given: "B" }).catch((e) => e);
    expect(err).toMatchObject({ status: 503, code: "ai_not_configured" });
  });

  test("an unreachable endpoint is ai_unreachable", async () => {
    const config = readAiConfig({ AI_BASE_URL: "http://127.0.0.1:9/v1", AI_API_KEY: "k" });
    const err = await gradeShortAnswer({ config }, { prompt: "Why?", modelAnswer: "B", keyPoints: [], given: "B" }).catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: "ai_unreachable" });
  });
});
