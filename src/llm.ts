import * as vscode from "vscode";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { LessonResponse, LessonResponseSchema, parseLessonFromText } from "./schema";
import { JSON_SHAPE_INSTRUCTIONS, SYSTEM_PROMPT } from "./prompts";

export const API_KEY_SECRET = "learnloop.anthropicApiKey";

const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1", "claude-fable-5-2"]);

export interface Generated {
  lesson: LessonResponse;
  providerLabel: string;
}

export async function generateLesson(
  secrets: vscode.SecretStorage,
  userPrompt: string,
  token: vscode.CancellationToken,
): Promise<Generated> {
  const config = vscode.workspace.getConfiguration("learnloop");
  const provider = config.get<string>("provider", "auto");
  const apiKey = await secrets.get(API_KEY_SECRET);

  if (provider === "anthropic" || (provider === "auto" && apiKey)) {
    if (!apiKey) {
      throw new Error("No Anthropic API key set. Run “LearnLoop: Set Anthropic API key”.");
    }
    const model = config.get<string>("anthropicModel", "claude-haiku-5-5");
    return { lesson: await viaAnthropic(apiKey, model, userPrompt, token), providerLabel: model };
  }
  return viaCopilot(userPrompt, token);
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
    if (error instanceof Anthropic.AuthenticationError) {
      throw new Error("Your Anthropic API key was rejected. Set it again with “LearnLoop: Set Anthropic API key”.");
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new Error("Anthropic rate limit reached. Wait a minute and try again.");
    }
    if (error instanceof Anthropic.APIError) {
      throw new Error(`Anthropic API error ${error.status ?? ""}: ${error.message}`);
    }
    throw error;
  } finally {
    sub.dispose();
  }
}

const LESSON_TOOL = "save_lesson";

/** JSON schema for the tool, without the "$schema" key that some model providers reject. */
function lessonToolSchema(): object {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(LessonResponseSchema) as Record<string, unknown>;
  return schema;
}

async function viaCopilot(userPrompt: string, token: vscode.CancellationToken): Promise<Generated> {
  if (!vscode.lm?.selectChatModels) {
    throw new Error("This editor does not offer built-in language models. Set an Anthropic API key instead.");
  }
  const models = await vscode.lm.selectChatModels({ vendor: "copilot" });
  if (models.length === 0) {
    throw new Error(
      "No Copilot model available. Sign in to GitHub Copilot (the free plan works), or set an Anthropic API key with “LearnLoop: Set Anthropic API key”.",
    );
  }
  const model = models[0];
  const providerLabel = `Copilot · ${model.name}`;

  // The lesson comes back as a tool call: VS Code hands us already-parsed JSON,
  // so code samples with quotes or newlines can't break it.
  const tool: vscode.LanguageModelChatTool = {
    name: LESSON_TOOL,
    description: "Save the lesson for the developer. Always call this exactly once with the full lesson.",
    inputSchema: lessonToolSchema(),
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
      const parsed = LessonResponseSchema.safeParse(toolInput);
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
      else if (part instanceof vscode.LanguageModelToolCallPart && part.name === LESSON_TOOL) toolInput = part.input;
    }
  } catch (error) {
    if (error instanceof vscode.LanguageModelError) {
      throw new Error(`Copilot model error (${error.code}): ${error.message}`);
    }
    throw error;
  }
  return { text, toolInput };
}
