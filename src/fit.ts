// Keeps the code we send within a model's input limit. No vscode import, so it can be tested alone.

const MIN_CODE = 400;
const MAX_RETRIES = 5;

/** Cuts to at most `max` characters, at the end of a line when there is one nearby. */
export function cutCode(code: string, max: number): string {
  if (code.length <= max) return code;
  const head = code.slice(0, Math.max(0, Math.floor(max)));
  const lineEnd = head.lastIndexOf("\n");
  return lineEnd > head.length * 0.8 ? head.slice(0, lineEnd) : head;
}

export function isTokenLimitError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /token limit|context (length|window)|too many tokens|prompt is too long|max_prompt_tokens|model_max_prompt/i.test(message);
}

/** Shortens `code` until the whole prompt, as counted by the model, is at most `limit` tokens. */
export async function fitCode(code: string, limit: number, countPrompt: (code: string) => Promise<number>): Promise<string> {
  let current = code;
  for (let i = 0; i < 8; i++) {
    const tokens = await countPrompt(current);
    if (tokens <= limit || current.length <= MIN_CODE) return current;
    current = cutCode(current, Math.max(MIN_CODE, current.length * Math.min(0.9, (limit / tokens) * 0.95)));
  }
  return current;
}

/** Runs `send`; if the model still says the prompt is too long, retries with half the code. */
export async function sendFitting<T>(code: string, send: (code: string) => Promise<T>): Promise<{ result: T; sent: string }> {
  let current = code;
  for (let retry = 0; ; retry++) {
    try {
      return { result: await send(current), sent: current };
    } catch (error) {
      if (!isTokenLimitError(error)) throw error;
      if (retry >= MAX_RETRIES || current.length <= MIN_CODE) {
        throw new Error("This change is too big for the AI model. Select a smaller piece of code and use “Learn from selected code”.");
      }
      current = cutCode(current, Math.max(MIN_CODE, current.length / 2));
    }
  }
}
