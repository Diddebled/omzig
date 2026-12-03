import { describe, expect, test } from "vitest";
import { explainAnswer, generateQuestions, gradeShortAnswer, readAiConfig } from "./ai.ts";
import { stubAi } from "./test/stub-ai.ts";

async function stub(contents: string[]) {
  const { seen, env } = await stubAi(contents);
  return { seen, config: readAiConfig(env) };
}

const drafts = {
  title: "Letters",
  questions: [
    { type: "mcq", prompt: "Pick B", choices: ["A", "B", "C", "D"], answer: "B", accepted_answers: [], explanation: "B.", source_quote: "B is it." },
    { type: "true_false", prompt: "Sky is blue.", choices: ["True", "False"], answer: "True", accepted_answers: [], explanation: "", source_quote: "" },
    { type: "mcq", prompt: "Broken", choices: ["A", "C"], answer: "B", accepted_answers: [], explanation: "", source_quote: "" },
  ],
};

describe("AI client", () => {
  test("generates questions in JSON mode with thinking left on, dropping malformed ones", async () => {
    const { seen, config } = await stub([JSON.stringify(drafts)]);
    const result = await generateQuestions({ config }, { material: "Some notes about B.", count: 3, types: ["mcq", "true_false"] });

    expect(result.data.title).toBe("Letters");
    expect(result.data.questions.map((q) => q.prompt)).toEqual(["Pick B", "Sky is blue."]);
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 20 });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.auth).toBe("Bearer test-key");
    expect(seen[0]!.body).toMatchObject({ model: "flash-test", response_format: { type: "json_object" } });
    expect(seen[0]!.body).not.toHaveProperty("thinking");
    expect(JSON.stringify(seen[0]!.body.messages)).toContain("Some notes about B.");
  });

  test("grading turns thinking off and returns the verdict", async () => {
    const { seen, config } = await stub([JSON.stringify({ correct: true, feedback: "You named the key idea." })]);
    const result = await gradeShortAnswer({ config }, { prompt: "Why?", modelAnswer: "Because.", keyPoints: ["cause"], given: "Because of the cause" });
    expect(result.data).toEqual({ correct: true, feedback: "You named the key idea." });
    // DeepSeek's chat API turns thinking off with this field; it rejects reasoning_effort "none".
    expect(seen[0]!.body.thinking).toEqual({ type: "disabled" });
    expect(seen[0]!.body).not.toHaveProperty("reasoning_effort");
  });

  test("retries once after bad JSON and counts the tokens of both calls", async () => {
    const { seen, config } = await stub(["not json {", JSON.stringify({ explanation: "Because density." })]);
    const result = await explainAnswer({ config }, { prompt: "Why?", answer: "Density", explanation: "", given: "Magnetism" });
    expect(result.data).toEqual({ explanation: "Because density." });
    expect(seen).toHaveLength(2);
    expect(result.usage).toEqual({ inputTokens: 200, outputTokens: 40 });
  });

  test("gives up with ai_failed after blank content twice, still reporting tokens", async () => {
    const { seen, config } = await stub(["   ", "  "]);
    const err = await explainAnswer({ config }, { prompt: "Why?", answer: "Density", explanation: "", given: "x" }).catch((e) => e);
    expect(err).toMatchObject({ status: 502, code: "ai_failed", usage: { inputTokens: 200, outputTokens: 40 } });
    expect(seen).toHaveLength(2);
  });

  test("AI_THINKING=off turns thinking off for generation too", async () => {
    const { seen, config } = await stub([JSON.stringify(drafts)]);
    await generateQuestions({ config: { ...config, thinking: "off" } }, { material: "notes", count: 2, types: ["mcq"] });
    // DeepSeek's chat API turns thinking off with this field; it rejects reasoning_effort "none".
    expect(seen[0]!.body.thinking).toEqual({ type: "disabled" });
    expect(seen[0]!.body).not.toHaveProperty("reasoning_effort");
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
