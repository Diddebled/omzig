import { z } from "zod";
import { questionDraftSchema, type QuestionDraft, type QuestionType } from "../shared/question.ts";
import { HttpError } from "./http.ts";

/**
 * The AI client: one OpenAI-compatible chat endpoint (DeepSeek by default, Ollama works too),
 * called with plain fetch in JSON mode and validated with zod. Every call retries once when the
 * reply is blank or doesn't match the schema.
 */

export type AiConfig = {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** "auto": generation thinks, grading and explaining don't. "off": nothing thinks. */
  thinking: "auto" | "off";
  maxInputChars: number;
  allowLan: boolean;
  caps: Record<AiAction, number>;
  /** USD per million tokens, for the spend estimate. */
  prices: { inputPerM: number; outputPerM: number };
};

export type AiAction = "generate" | "grade" | "explain";
export type AiUsage = { inputTokens: number; outputTokens: number };
export type AiResult<T> = { data: T; usage: AiUsage };
/** `signal` aborts the call, for example when the person waiting for it leaves. */
export type AiDeps = { config: AiConfig; fetch?: typeof fetch; signal?: AbortSignal };

function num(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return raw !== undefined && raw.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function readAiConfig(env: Record<string, string | undefined>): AiConfig {
  return {
    baseUrl: (env.AI_BASE_URL || "https://api.deepseek.com").replace(/\/+$/, ""),
    apiKey: env.AI_API_KEY?.trim() ?? "",
    model: env.AI_MODEL || "deepseek-flash",
    thinking: env.AI_THINKING === "off" ? "off" : "auto",
    maxInputChars: num(env.AI_MAX_INPUT_CHARS, 1_000_000),
    allowLan: env.ALLOW_LAN_AI?.trim().toLowerCase() !== "false",
    caps: {
      generate: num(env.AI_DAILY_GENERATE, 10),
      grade: num(env.AI_DAILY_GRADE, 100),
      explain: num(env.AI_DAILY_EXPLAIN, 50),
    },
    prices: { inputPerM: num(env.AI_PRICE_INPUT_PER_M, 0.3), outputPerM: num(env.AI_PRICE_OUTPUT_PER_M, 1.2) },
  };
}

/** An AI failure that still cost tokens, so callers can record them. */
export class AiError extends HttpError {
  readonly usage: AiUsage;
  constructor(status: number, code: string, message: string, usage: AiUsage) {
    super(status, code, message);
    this.usage = usage;
  }
}

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable().optional() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number().default(0), completion_tokens: z.number().default(0) }).partial().optional(),
});

/** Throws 503 when no key is set, so routes can refuse before doing any work. */
export function assertAiConfigured(config: AiConfig): void {
  if (!config.apiKey) {
    throw new HttpError(503, "ai_not_configured", "AI is off. Add your key to .env (AI_API_KEY) and restart Omzig.");
  }
}

async function chatJson<T>(
  deps: AiDeps,
  request: { action: AiAction; system: string; user: string; images?: string[]; schema: z.ZodType<T>; maxTokens: number },
): Promise<AiResult<T>> {
  const { config } = deps;
  assertAiConfigured(config);
  const thinking = config.thinking === "auto" && request.action === "generate";
  const usage: AiUsage = { inputTokens: 0, outputTokens: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await (deps.fetch ?? fetch)(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: "system", content: request.system },
            {
              role: "user",
              content: request.images?.length
                ? [{ type: "text", text: request.user }, ...request.images.map((url) => ({ type: "image_url", image_url: { url } }))]
                : request.user,
            },
          ],
          response_format: { type: "json_object" },
          max_tokens: request.maxTokens,
          // DeepSeek's switch (it rejects reasoning_effort "none"). Left out, the model thinks by default.
          ...(!thinking && { thinking: { type: "disabled" } }),
        }),
        signal: AbortSignal.any([AbortSignal.timeout(request.action === "generate" ? 300_000 : 60_000), ...(deps.signal ? [deps.signal] : [])]),
      });
    } catch {
      if (deps.signal?.aborted) throw new AiError(499, "ai_cancelled", "Stopped.", usage);
      throw new AiError(502, "ai_unreachable", "Couldn't reach the AI. Check your connection and AI_BASE_URL.", usage);
    }
    if (!res.ok) {
      const detail = res.status === 401 ? " The key in .env was rejected." : res.status === 402 ? " The AI account is out of credit." : "";
      throw new AiError(502, "ai_unreachable", `The AI service answered with an error (${res.status}).${detail}`, usage);
    }
    const parsed = completionSchema.safeParse(await res.json().catch(() => null));
    if (parsed.success) {
      usage.inputTokens += parsed.data.usage?.prompt_tokens ?? 0;
      usage.outputTokens += parsed.data.usage?.completion_tokens ?? 0;
      const content = parsed.data.choices[0]!.message.content?.trim();
      if (content) {
        try {
          const data = request.schema.safeParse(JSON.parse(content));
          if (data.success) return { data: data.data, usage };
        } catch {
          // Not JSON: fall through to the retry.
        }
      }
    }
  }
  throw new AiError(502, "ai_failed", "The AI didn't send back a usable answer. Try again.", usage);
}

const typeNames: Record<QuestionType, string> = {
  mcq: "mcq (4 choices, exactly one right)",
  true_false: 'true_false (answer "True" or "False")',
  fill: "fill (prompt with ____ for one missing word or short phrase)",
  short: "short (a one or two sentence answer)",
};

/** Keeps only drafts the quiz can actually play. */
function playable(q: QuestionDraft): boolean {
  if (q.type === "mcq") return q.choices.length >= 2 && q.choices.includes(q.answer);
  if (q.type === "true_false") return q.answer === "True" || q.answer === "False";
  return true;
}

export type GeneratedDeck = { title: string; questions: QuestionDraft[] };

/** Writes a deck from text and/or photos (data URLs). Malformed questions are dropped; none left counts as a failed reply. */
export async function generateQuestions(
  deps: AiDeps,
  input: { material: string; images?: string[]; count: number; types: QuestionType[] },
): Promise<AiResult<GeneratedDeck>> {
  const schema = z
    .object({ title: z.string().default(""), questions: z.array(questionDraftSchema) })
    .transform((r) => ({ title: r.title.trim().slice(0, 80), questions: r.questions.filter(playable).slice(0, 50) }))
    .refine((r) => r.questions.length > 0);
  return chatJson(deps, {
    action: "generate",
    system: [
      "You write study quizzes from the user's material. Reply with JSON only, shaped like:",
      '{"title":"short deck title","questions":[{"type":"mcq","prompt":"...","choices":["...","...","...","..."],"answer":"...","accepted_answers":[],"explanation":"...","source_quote":"..."}]}',
      `Write about ${input.count} questions using only these types: ${input.types.map((t) => typeNames[t]).join("; ")}.`,
      "Test the important ideas, not trivia. Base every question on the material only.",
      "answer must match one choice exactly for mcq. accepted_answers: other spellings for fill, key points for short.",
      "explanation: one or two sentences on why the answer is right. source_quote: a short exact quote from the material that supports it.",
    ].join("\n"),
    user: input.material || "The material is in the attached photos.",
    images: input.images,
    schema,
    maxTokens: 8000,
  });
}

export async function gradeShortAnswer(
  deps: AiDeps,
  input: { prompt: string; modelAnswer: string; keyPoints: string[]; given: string },
): Promise<AiResult<{ correct: boolean; feedback: string }>> {
  return chatJson(deps, {
    action: "grade",
    system: [
      "You grade a student's short answer against a model answer. Reply with JSON only:",
      '{"correct": true or false, "feedback": "one short sentence to the student"}',
      "Mark it correct when it gets the main idea right, even in different words or with small slips. Ignore spelling.",
    ].join("\n"),
    user: JSON.stringify({ question: input.prompt, model_answer: input.modelAnswer, key_points: input.keyPoints, student_answer: input.given }),
    schema: z.object({ correct: z.boolean(), feedback: z.string() }),
    maxTokens: 300,
  });
}

export async function explainAnswer(
  deps: AiDeps,
  input: { prompt: string; answer: string; explanation: string; given: string },
): Promise<AiResult<{ explanation: string }>> {
  return chatJson(deps, {
    action: "explain",
    system: [
      "A student got a quiz question wrong. Explain the right answer simply, in at most 120 words,",
      "and say why their answer was off if that helps. Reply with JSON only: {\"explanation\": \"...\"}",
    ].join("\n"),
    user: JSON.stringify({ question: input.prompt, right_answer: input.answer, short_explanation: input.explanation, student_answer: input.given }),
    schema: z.object({ explanation: z.string().min(1) }),
    maxTokens: 600,
  });
}
