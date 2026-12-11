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
  docs: z.array(z.object({ title: z.string(), url: z.string() })),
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
    .map((c) => ({ ...c, docs: safeDocs(c.docs) }))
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
    const result = LessonResponseSchema.safeParse(withDocs(json));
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

// Grade for the developer's own one-sentence explanation ("Explain it back").
export const ExplanationGradeSchema = z.object({
  verdict: z.enum(["solid", "partial", "off"]),
  feedback: z.string(),
  betterVersion: z.string(),
});
export type ExplanationGrade = z.infer<typeof ExplanationGradeSchema>;

/** Keeps at most 3 https links with a title; anything else (javascript:, http:, junk) is dropped. */
export function safeDocs(docs: { title: string; url: string }[] | undefined): { title: string; url: string }[] {
  return (docs ?? [])
    .filter((d) => {
      try {
        return d.title.trim() !== "" && new URL(d.url).protocol === "https:";
      } catch {
        return false;
      }
    })
    .slice(0, 3);
}

/** Lessons from older prompts or lenient models may lack "docs": default it to an empty list. */
export function withDocs(json: unknown): unknown {
  if (json && typeof json === "object" && Array.isArray((json as { concepts?: unknown }).concepts)) {
    for (const c of (json as { concepts: Record<string, unknown>[] }).concepts) {
      if (c && typeof c === "object" && !Array.isArray(c.docs)) c.docs = [];
    }
  }
  return json;
}
