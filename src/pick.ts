// Chooses what to teach from when a change is too big to send whole. Runs locally, with no AI and no vscode import.
import { createHash } from "node:crypto";
import { cutCode, Piece } from "./fit";

export interface ChangedFile {
  path: string;
  /** Its part of the diff, or "--- new file: path" followed by the content. */
  text: string;
}

const GENERATED = /(^|\/)(dist|build|out|coverage|vendor|node_modules|__snapshots__|\.next|target|generated|__generated__)\/|\.(min\.(js|css)|map|snap|svg|csv|lock|sum)$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock)$/i;
const SUPPORT = /\.(md|mdx|txt|json|jsonc|ya?ml|toml|ini|cfg|xml|html|css|scss|less)$|(^|\/)[^/]+\.config\.[a-z]+$|(^|\/)(Dockerfile|Makefile|\.[^/]+)$/i;
const TEST = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$|_test\.[a-z]+$/i;

/** Signs that code holds something worth a lesson, in the common languages. */
const SIGNALS = [
  /\b(async|await|Promise|asyncio|goroutine|go func|CompletableFuture)\b/,
  /\b(try|catch|except|finally|rescue|raise|throw)\b/,
  /\buse(Effect|Memo|Callback|Reducer|Ref|Context|LayoutEffect)\b/,
  /\b(map|filter|reduce|flatMap|groupBy)\s*\(/,
  /\b(setTimeout|setInterval|clearTimeout|AbortController|addEventListener|subscribe)\b/,
  /\b(JOIN|GROUP BY|TRANSACTION|CREATE INDEX|PARTITION BY)\b/,
  /\b(class|interface|abstract|extends|implements|trait|Protocol)\b/,
  /<[A-Z]\w*( extends |,\s*[A-Z]\w*)?.*>\s*\(/,
  /\b(yield|lambda|with|defer|match|decorator)\b|^\s*@\w+/m,
  /\b(new (Map|Set|WeakMap)|cache|memo|debounce|throttle|lru)\b/i,
  /\b(hash|token|verify|sanitize|escape|middleware|csrf)\w*\b/i,
  /new RegExp|\.(match|replace|test|exec)\(\s*\//,
];

const isDiff = (text: string) => /^diff --(git|cc|combined) /.test(text);

/** The new code only: added lines of a diff, or a new file's whole content. */
function addedCode(text: string): string {
  if (!isDiff(text)) return text.slice(text.indexOf("\n") + 1);
  return text
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1))
    .join("\n");
}

function interest(code: string): number {
  const lines = code.split("\n").filter((l) => l.trim().length > 2).length;
  if (!lines) return 0;
  return Math.sqrt(Math.min(lines, 300)) + 3 * SIGNALS.filter((s) => s.test(code)).length;
}

export function scoreFile(file: ChangedFile): number {
  const weight = GENERATED.test(file.path) ? 0.02 : SUPPORT.test(file.path) ? 0.25 : TEST.test(file.path) ? 0.5 : 1;
  return weight * interest(addedCode(file.text));
}

export const fingerprint = (file: ChangedFile) => createHash("sha1").update(`${file.path}\n${file.text}`).digest("hex").slice(0, 16);

/** Splits `git diff` / `git show` output into files. */
export function splitDiff(diff: string): ChangedFile[] {
  return diff
    .split(/^(?=diff --(?:git|cc|combined) )/m)
    .filter(isDiff)
    .map((text) => {
      const head = text.split(/^@@/m)[0];
      const path =
        /^\+\+\+ b\/(.+?)\t?$/m.exec(head)?.[1] ?? /^--- a\/(.+?)\t?$/m.exec(head)?.[1] ?? /^diff --git .* b\/(.+)$/m.exec(head)?.[1] ?? /^diff --\S+ (.+)$/m.exec(head)?.[1] ?? "";
      return { path, text: text.trimEnd() };
    });
}

/** One file within `max` characters: its most interesting hunks (or top-level blocks), in their original order. */
function trimFile(file: ChangedFile, max: number): string {
  if (file.text.length <= max) return file.text;
  const parts = isDiff(file.text) ? file.text.split(/^(?=@@)|\n(?=[+ ]?\n[+ ]\S)/m) : file.text.split(/\n(?=\n\S)/);
  const keep = new Map<number, string>([[0, cutCode(parts[0], max)]]);
  let left = max - keep.get(0)!.length;
  const ranked = parts
    .map((text, i) => ({ i, text, score: interest(isDiff(file.text) ? text.replace(/^[^+].*$/gm, "") : text) }))
    .slice(1)
    .sort((a, b) => b.score - a.score);
  for (const part of ranked) {
    if (left < 200) break;
    const text = cutCode(part.text, left - 10);
    keep.set(part.i, text);
    left -= text.length + 5;
  }
  let last = -1;
  return [...keep]
    .sort(([a], [b]) => a - b)
    .map(([i, text]) => {
      const gap = i > last + 1 ? "\n…\n" : "\n";
      last = i;
      return (i === 0 ? "" : gap) + text.replace(/^\n+|\n+$/g, "");
    })
    .join("");
}

/**
 * The best part of a change within `max` characters. Everything, if it fits. Otherwise the most instructive
 * files first, a few in depth rather than a little of each. `taught` holds fingerprints of files that already
 * gave a lesson: they go last, so running LearnLoop again moves on to the rest.
 */
export function pickChanges(files: ChangedFile[], max: number, taught: ReadonlySet<string> = new Set()): Piece {
  const whole = files.map((f) => f.text).join("\n\n");
  if (whole.length <= max && !files.some((f) => taught.has(fingerprint(f)))) return { text: whole, files: files.map((f) => f.path) };

  const ranked = files
    .map((file) => ({ file, size: 0, score: scoreFile(file) * (taught.has(fingerprint(file)) ? 0.01 : 1) }))
    .sort((a, b) => b.score - a.score);

  // Names of the files left out give the model some context, for a few tokens.
  const namesRoom = Math.min(600, max * 0.1);
  let left = max - namesRoom;
  const cap = Math.max(1500, left * 0.4);
  for (const r of ranked) {
    if (left < 300) break;
    r.size = Math.min(r.file.text.length, cap, left);
    left -= r.size + 2;
  }
  for (const r of ranked) {
    const more = Math.min(r.file.text.length - r.size, Math.max(0, left));
    if (r.size > 0 && more > 0) {
      r.size += more;
      left -= more;
    }
  }

  const chosen = ranked.filter((r) => r.size > 0);
  const others = ranked.filter((r) => r.size === 0).map((r) => r.file.path);
  let names = "";
  for (const name of others) {
    if (names.length + name.length > namesRoom - 60) break;
    names += `${names ? ", " : ""}${name}`;
  }
  const text = chosen.map((r) => trimFile(r.file, r.size)).join("\n\n");
  return {
    text: names ? `${text}\n\nAlso changed, not shown: ${names}` : text,
    files: chosen.map((r) => r.file.path),
  };
}
