import { z } from "zod";

// What the model must return. Kept free of min/max constraints so it works with
// structured outputs; counts are checked in normalizeLesson() instead.
export const QuizQuestionSchema = z.object({
  question: z.string(),
  choices: z.array(z.string()),
  answerIndex: z.number(), // integer check happens in normalizeLesson()
  explanation: z.string(),
});

export const ExerciseSchema = z.object({
  task: z.string(),
  starterCode: z.string(),
  hint: z.string(),
  solution: z.string(),
});

export const ConceptLessonSchema = z.object({
  name: z.string(),
  language: z.string(),
  difficulty: z.enum(["beginner", "intermediate", "advanced"]),
  summary: z.string(),
  whyItMatters: z.string(),
  explanation: z.string(),
  codeExcerpt: z.string(),
  file: z.string(),
  quiz: z.array(QuizQuestionSchema),
  exercise: ExerciseSchema,
});

export const LessonResponseSchema = z.object({
  concepts: z.array(ConceptLessonSchema),
});

export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;
export type ConceptLesson = z.infer<typeof ConceptLessonSchema>;
export type LessonResponse = z.infer<typeof LessonResponseSchema>;

/** Drops malformed quiz questions and caps how many concepts come back. */
export function normalizeLesson(raw: LessonResponse, maxConcepts = 2): LessonResponse {
  const concepts = raw.concepts
    .map((c) => ({
      ...c,
      quiz: c.quiz.filter(
        (q) =>
          q.choices.length >= 2 &&
          Number.isInteger(q.answerIndex) &&
          q.answerIndex >= 0 &&
          q.answerIndex < q.choices.length,
      ),
    }))
    .filter((c) => c.name.trim() && c.quiz.length > 0)
    .slice(0, maxConcepts);
  return { concepts };
}

/** Reads a lesson out of free text (used when Copilot answers without the tool). */
export function parseLessonFromText(text: string): LessonResponse {
  const trimmed = text.trim();
  const candidates: string[] = [trimmed];
  // Whole reply wrapped in one code fence: strip only the outer fence, so fences inside strings survive.
  const outerFence = trimmed.match(/^```(?:json)?\s*([\s\S]*)```$/);
  if (outerFence) candidates.push(outerFence[1]);
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(trimmed.slice(start, end + 1));

  let lastError = "the model did not return JSON";
  for (const candidate of candidates) {
    let json: unknown;
    try {
      json = JSON.parse(candidate);
    } catch (error) {
      lastError = `invalid JSON (${error instanceof Error ? error.message : String(error)})`;
      continue;
    }
    const result = LessonResponseSchema.safeParse(json);
    if (result.success) return result.data;
    lastError = `the JSON did not match the lesson format (${result.error.issues[0]?.message ?? "unknown"})`;
  }
  throw new Error(lastError);
}

// AI feedback on an exercise answer ("Check my answer").
export const AnswerCheckSchema = z.object({
  verdict: z.enum(["correct", "almost", "incorrect"]),
  feedback: z.string(),
  hint: z.string(),
});
export type AnswerCheck = z.infer<typeof AnswerCheckSchema>;
