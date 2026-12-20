import * as vscode from "vscode";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AnswerCheck, AnswerCheckSchema, ExplanationGrade, ExplanationGradeSchema, LessonResponse, LessonResponseSchema, parseLessonFromText, withDocs } from "./schema";
import { fitSize, Piece, sendFitting, Shrink } from "./fit";
import { buildCheckPrompt, buildExplainPrompt, CHECK_SYSTEM_PROMPT, EXPLAIN_SYSTEM_PROMPT, JSON_SHAPE_INSTRUCTIONS, SYSTEM_PROMPT } from "./prompts";

export const API_KEY_SECRET = "learnloop.anthropicApiKey";

const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1", "claude-fable-5-2"]);

export interface Generated {
  lesson: LessonResponse;
  providerLabel: string;
  /** The code that was really sent: less than given when the model's limit is small. */
  sent: Piece;
}

type Provider = { kind: "anthropic"; apiKey: string; model: string } | { kind: "copilot" };

async function resolveProvider(secrets: vscode.SecretStorage): Promise<Provider> {
  const config = vscode.workspace.getConfiguration("learnloop");
  const provider = config.get<string>("provider", "auto");
  const apiKey = await secrets.get(API_KEY_SECRET);
  if (provider === "anthropic" || (provider === "auto" && apiKey)) {
    if (!apiKey) {
      throw new Error("No Anthropic API key set. Run “LearnLoop: Set Anthropic API key”.");
    }
    return { kind: "anthropic", apiKey, model: config.get<string>("anthropicModel", "claude-haiku-5-5") };
  }
  return { kind: "copilot" };
}

export async function generateLesson(
  secrets: vscode.SecretStorage,
  shrink: Shrink,
  maxChars: number,
  buildPrompt: (code: string) => string,
  token: vscode.CancellationToken,
): Promise<Generated> {
  const provider = await resolveProvider(secrets);
  if (provider.kind === "anthropic") {
    const { result, sent } = await sendFitting(shrink, maxChars, (c) => viaAnthropic(provider.apiKey, provider.model, buildPrompt(c), token));
    return { lesson: result, providerLabel: provider.model, sent };
  }

  // Copilot models have very different input limits, so measure the prompt with the model itself.
  const model = await copilotModel();
  const limit = model.maxInputTokens - COPILOT_RESERVE;
  const overhead = `${SYSTEM_PROMPT}\n${JSON.stringify(toolSchema(LessonResponseSchema))}\n`;
  const size =
    limit > 0
      ? await fitSize(shrink, maxChars, limit, async (c) => model.countTokens(overhead + buildPrompt(c), token))
      : maxChars;
  const { result, sent } = await sendFitting(shrink, size, (c) => viaCopilot(model, buildPrompt(c), token));
  return { ...result, sent };
}

/** Room for message framing and the instructions of a second try. */
const COPILOT_RESERVE = 800;

/** Asks the model whether an exercise answer is right, without revealing the solution. */
export function checkAnswer(
  secrets: vscode.SecretStorage,
  exercise: { concept: string; language: string; task: string; solution: string; answer: string },
  token: vscode.CancellationToken,
): Promise<AnswerCheck> {
  return askStructured(secrets, CHECK_SYSTEM_PROMPT, buildCheckPrompt(exercise), AnswerCheckSchema, token);
}

/** Grades the developer's one-sentence explanation of a concept ("Explain it back"). */
export function gradeExplanation(
  secrets: vscode.SecretStorage,
  concept: { name: string; language: string; summary: string; explanation: string; text: string },
  token: vscode.CancellationToken,
): Promise<ExplanationGrade> {
  return askStructured(secrets, EXPLAIN_SYSTEM_PROMPT, buildExplainPrompt(concept), ExplanationGradeSchema, token);
}

/** One short structured answer (feedback, grades) from Claude or Copilot. */
async function askStructured<T>(
  secrets: vscode.SecretStorage,
  system: string,
  userPrompt: string,
  schema: z.ZodType<T>,
  token: vscode.CancellationToken,
): Promise<T> {
  const provider = await resolveProvider(secrets);
  if (provider.kind === "anthropic") {
    const client = new Anthropic({ apiKey: provider.apiKey });
    const abort = new AbortController();
    const sub = token.onCancellationRequested(() => abort.abort());
    try {
      const response = await client.beta.messages.parse(
        {
          model: provider.model,
          max_tokens: 2000,
          system,
          messages: [{ role: "user", content: userPrompt }],
          output_config: { effort: "low", format: betaZodOutputFormat(schema) },
        },
        { signal: abort.signal },
      );
      if (!response.parsed_output) throw new Error("The model's feedback could not be read. Try again.");
      return response.parsed_output as T;
    } catch (error) {
      throw anthropicError(error);
    } finally {
      sub.dispose();
    }
  }

  const model = await copilotModel();
  const tool: vscode.LanguageModelChatTool = {
    name: FEEDBACK_TOOL,
    description: "Give the developer your feedback. Always call this exactly once.",
    inputSchema: toolSchema(schema),
  };
  const messages = [
    vscode.LanguageModelChatMessage.User(`${system}\n\nAnswer by calling the \`${FEEDBACK_TOOL}\` tool.`),
    vscode.LanguageModelChatMessage.User(userPrompt),
  ];
  const { text, toolInput } = await askCopilot(model, messages, token, tool);
  const parsed = schema.safeParse(toolInput ?? jsonIn(text));
  if (!parsed.success) throw new Error("Copilot's feedback could not be read. Try again.");
  return parsed.data;
}

function jsonIn(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

function anthropicError(error: unknown): unknown {
  if (error instanceof Anthropic.AuthenticationError) {
    return new Error("Your Anthropic API key was rejected. Set it again with “LearnLoop: Set Anthropic API key”.");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new Error("Anthropic rate limit reached. Wait a minute and try again.");
  }
  if (error instanceof Anthropic.APIError) {
    return new Error(`Anthropic API error ${error.status ?? ""}: ${error.message}`);
  }
  return error;
}

async function viaAnthropic(
  apiKey: string,
  model: string,
  userPrompt: string,
  token: vscode.CancellationToken,
): Promise<LessonResponse> {
  const client = new Anthropic({ apiKey });
  const abort = new AbortController();
  const sub = token.onCancellationRequested(() => abort.abort());

  // Refusal fallbacks are only offered on some models; skip them for the others.
  const supportsFallbacks = FALLBACK_MODELS.has(model);

  try {
    const response = await client.beta.messages.parse(
      {
        model,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: userPrompt }],
        output_config: {
          effort: "medium",
          format: betaZodOutputFormat(LessonResponseSchema),
        },
        ...(supportsFallbacks
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      },
      { signal: abort.signal },
    );

    if (response.stop_reason === "refusal") {
      throw new Error("The model declined to write a lesson for this code.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new Error("The lesson was cut off. Try a smaller change or select less code.");
    }
    if (!response.parsed_output) {
      throw new Error("The model's answer could not be read as a lesson.");
    }
    return response.parsed_output;
  } catch (error) {
    throw anthropicError(error);
  } finally {
    sub.dispose();
  }
}

const LESSON_TOOL = "save_lesson";
const FEEDBACK_TOOL = "give_feedback";

/** JSON schema for a tool, without the "$schema" key that some model providers reject. */
function toolSchema(zodSchema: z.ZodType): object {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(zodSchema) as Record<string, unknown>;
  return schema;
}

async function copilotModel(): Promise<vscode.LanguageModelChat> {
  if (!vscode.lm?.selectChatModels) {
    throw new Error("This editor does not offer built-in language models. Set an Anthropic API key instead.");
  }
  const models = await vscode.lm.selectChatModels({ vendor: "copilot" });
  if (models.length === 0) {
    throw new Error(
      "No Copilot model available. Sign in to GitHub Copilot (the free plan works), or set an Anthropic API key with “LearnLoop: Set Anthropic API key”.",
    );
  }
  return models[0];
}

async function viaCopilot(
  model: vscode.LanguageModelChat,
  userPrompt: string,
  token: vscode.CancellationToken,
): Promise<Omit<Generated, "sent">> {
  const providerLabel = `Copilot · ${model.name}`;

  // The lesson comes back as a tool call: VS Code hands us already-parsed JSON,
  // so code samples with quotes or newlines can't break it.
  const tool: vscode.LanguageModelChatTool = {
    name: LESSON_TOOL,
    description: "Save the lesson for the developer. Always call this exactly once with the full lesson.",
    inputSchema: toolSchema(LessonResponseSchema),
  };
  const messages = [
    vscode.LanguageModelChatMessage.User(
      `${SYSTEM_PROMPT}\n\nDeliver the lesson by calling the \`${LESSON_TOOL}\` tool. Do not write the lesson as text.`,
    ),
    vscode.LanguageModelChatMessage.User(userPrompt),
  ];

  let lastError = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { text, toolInput } = await askCopilot(model, messages, token, attempt === 1 ? tool : undefined);

    if (toolInput !== undefined) {
      const parsed = LessonResponseSchema.safeParse(withDocs(toolInput));
      if (parsed.success) return { lesson: parsed.data, providerLabel };
      lastError = `the lesson did not match the expected format (${parsed.error.issues[0]?.message ?? "unknown"})`;
    } else {
      try {
        return { lesson: parseLessonFromText(text), providerLabel };
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }

    // Second try: plain JSON, told what went wrong.
    messages.push(
      vscode.LanguageModelChatMessage.User(
        `Your previous answer could not be used: ${lastError}.\n${JSON_SHAPE_INSTRUCTIONS}\nThe JSON must be valid: escape every double quote inside strings as \\" and every newline as \\n. Do not use markdown code fences.`,
      ),
    );
  }
  throw new Error(`Copilot's answer could not be read as a lesson, even after a retry (${lastError}). Try again, or use “Learn from selected code” on a smaller piece.`);
}

async function askCopilot(
  model: vscode.LanguageModelChat,
  messages: vscode.LanguageModelChatMessage[],
  token: vscode.CancellationToken,
  tool: vscode.LanguageModelChatTool | undefined,
): Promise<{ text: string; toolInput: unknown }> {
  const options: vscode.LanguageModelChatRequestOptions = tool
    ? { tools: [tool], toolMode: vscode.LanguageModelChatToolMode.Required }
    : {};
  let text = "";
  let toolInput: unknown;
  try {
    const response = await model.sendRequest(messages, options, token);
    for await (const part of response.stream) {
      if (part instanceof vscode.LanguageModelTextPart) text += part.value;
      else if (part instanceof vscode.LanguageModelToolCallPart && part.name === tool?.name) toolInput = part.input;
    }
  } catch (error) {
    if (error instanceof vscode.LanguageModelError) {
      throw new Error(`Copilot model error (${error.code}): ${error.message}`);
    }
    throw error;
  }
  return { text, toolInput };
}
