import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { ChangedFile, splitDiff } from "./pick";

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 20 * 1024 * 1024 });
  return stdout;
}

export interface CapturedChanges {
  label: string;
  files: ChangedFile[];
}

// Files the model learns nothing from, and files that may hold secrets (never sent).
const SKIP = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|.*\.min\.(js|css)|.*\.map|\.env[^/]*|.*\.pem|.*\.key|id_rsa[^/]*|\.npmrc)$/;
const EXCLUDE = [
  ":(exclude)package-lock.json",
  ":(exclude)yarn.lock",
  ":(exclude)pnpm-lock.yaml",
  ":(exclude,glob)**/.env*",
  ":(exclude,glob)**/*.pem",
  ":(exclude,glob)**/*.key",
  ":(exclude,glob)**/id_rsa*",
  ":(exclude,glob)**/.npmrc",
];
// Same output whatever the user's git config says.
const PLAIN_DIFF = ["--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/"];
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp4|mp3|exe|dll|so|dylib)$/i;

/**
 * Uncommitted changes (staged, unstaged and new files) if there are any,
 * otherwise the last commit. Returns null when there is nothing to learn from.
 */
export async function captureChanges(cwd: string): Promise<CapturedChanges | null> {
  try {
    await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  } catch {
    throw new Error("This folder is not a git repository. Use “Learn from selected code” instead, or run `git init`.");
  }

  let hasHead = true;
  try {
    await git(cwd, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    hasHead = false;
  }

  const exclude = EXCLUDE;
  const tracked = hasHead ? splitDiff(await git(cwd, ["-c", "core.quotepath=false", "diff", "HEAD", ...PLAIN_DIFF, "--", ".", ...exclude])) : [];

  const untrackedList = (await git(cwd, ["ls-files", "--others", "--exclude-standard"]))
    .split("\n")
    .filter((f) => f && !SKIP.test(f) && !BINARY.test(f));
  const untracked: ChangedFile[] = [];
  for (const file of untrackedList.slice(0, 300)) {
    try {
      if ((await fs.stat(path.join(cwd, file))).size > 300_000) continue; // data or generated, not code to learn from
      const content = await fs.readFile(path.join(cwd, file), "utf8");
      if (content.trim() && !content.includes("\0")) untracked.push({ path: file, text: `--- new file: ${file}\n${content}` });
    } catch {
      // unreadable file: skip it
    }
  }

  const working = [...tracked, ...untracked];
  if (working.length) {
    return { label: "your uncommitted changes", files: working };
  }

  if (hasHead) {
    const last = splitDiff(await git(cwd, ["-c", "core.quotepath=false", "show", "HEAD", "--format=", ...PLAIN_DIFF, "--", ".", ...exclude]));
    if (last.length) {
      return { label: "your last commit", files: last };
    }
  }
  return null;
}

export interface ChangeStats {
  files: number;
  insertions: number;
}

/** How big the uncommitted change is (tracked diff + new files). Null when the folder is not a git repo. */
export async function diffStats(cwd: string): Promise<ChangeStats | null> {
  try {
    await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  } catch {
    return null;
  }
  let files = 0;
  let insertions = 0;
  let hasHead = true;
  try {
    await git(cwd, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    hasHead = false;
  }
  if (hasHead) {
    for (const line of (await git(cwd, ["diff", "HEAD", "--numstat", "--", ".", ...EXCLUDE])).split("\n")) {
      const [added] = line.split("\t");
      if (!line.trim()) continue;
      files++;
      insertions += Number(added) || 0; // "-" for binary files
    }
  }
  const untracked = (await git(cwd, ["ls-files", "--others", "--exclude-standard"]))
    .split("\n")
    .filter((f) => f && !SKIP.test(f) && !BINARY.test(f));
  for (const file of untracked.slice(0, 30)) {
    try {
      const stat = await fs.stat(path.join(cwd, file));
      if (stat.size > 1_000_000) continue;
      const content = await fs.readFile(path.join(cwd, file), "utf8");
      files++;
      insertions += content.split("\n").length;
    } catch {
      // unreadable file: skip it
    }
  }
  return { files, insertions };
}
