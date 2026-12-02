import { z } from "zod";

export const questionTypes = ["mcq", "true_false", "fill", "short"] as const;
export type QuestionType = (typeof questionTypes)[number];

/**
 * One question as the AI writes it and as it's stored. Flat on purpose:
 * `choices` is only filled for mcq (and ["True", "False"] for true_false),
 * `accepted_answers` lists extra spellings for fill and key points for short.
 */
export const questionDraftSchema = z.object({
  type: z.enum(questionTypes),
  prompt: z.string().min(1),
  choices: z.array(z.string()).default([]),
  answer: z.string().min(1),
  accepted_answers: z.array(z.string()).default([]),
  explanation: z.string().default(""),
  source_quote: z.string().default(""),
});
export type QuestionDraft = z.infer<typeof questionDraftSchema>;
