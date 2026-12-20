// Keeps the code we send within a model's input limit. No vscode import, so it can be tested alone.

const MIN_CODE = 400;
const MAX_RETRIES = 5;

/** What is sent to the model, and the files it comes from. */
export interface Piece {
  text: string;
  files: string[];
}

/** Gives the best piece of the code in at most `max` characters. */
export type Shrink = (max: number) => Piece;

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

/** The largest size, from `max` down, whose whole prompt is at most `limit` tokens as counted by the model. */
export async function fitSize(shrink: Shrink, max: number, limit: number, countPrompt: (code: string) => Promise<number>): Promise<number> {
  let size = max;
  for (let i = 0; i < 8; i++) {
    const { text } = shrink(size);
    const tokens = await countPrompt(text);
    if (tokens <= limit || size <= MIN_CODE) return size;
    size = Math.max(MIN_CODE, Math.min(size, text.length) * Math.min(0.9, (limit / tokens) * 0.95));
  }
  return size;
}

/** Runs `send`; if the model still says the prompt is too long, retries with half the code. */
export async function sendFitting<T>(shrink: Shrink, max: number, send: (code: string) => Promise<T>): Promise<{ result: T; sent: Piece }> {
  let size = max;
  for (let retry = 0; ; retry++) {
    const piece = shrink(size);
    try {
      return { result: await send(piece.text), sent: piece };
    } catch (error) {
      if (!isTokenLimitError(error)) throw error;
      if (retry >= MAX_RETRIES || size <= MIN_CODE) {
        throw new Error("This change is too big for the AI model. Select a smaller piece of code and use “Learn from selected code”.");
      }
      size = Math.max(MIN_CODE, Math.min(size, piece.text.length) / 2);
    }
  }
}
