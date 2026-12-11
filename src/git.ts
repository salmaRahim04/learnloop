import { execFile } from "node:child_process";
import { promisify } from "node:util";
import * as fs from "node:fs/promises";
import * as path from "node:path";

const run = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 20 * 1024 * 1024 });
  return stdout;
}

export interface CapturedChanges {
  label: string;
  text: string;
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
  const tracked = hasHead ? await git(cwd, ["diff", "HEAD", "--", ".", ...exclude]) : "";

  const untrackedList = (await git(cwd, ["ls-files", "--others", "--exclude-standard"]))
    .split("\n")
    .filter((f) => f && !SKIP.test(f) && !BINARY.test(f));
  const untracked: string[] = [];
  for (const file of untrackedList.slice(0, 30)) {
    try {
      const content = await fs.readFile(path.join(cwd, file), "utf8");
      untracked.push(`--- new file: ${file}\n${content}`);
    } catch {
      // unreadable file: skip it
    }
  }

  const working = [tracked.trim(), ...untracked].filter(Boolean).join("\n\n");
  if (working) {
    return { label: "your uncommitted changes", text: working };
  }

  if (hasHead) {
    const last = await git(cwd, ["show", "HEAD", "--format=commit %h: %s", "--", ".", ...exclude]);
    if (last.trim()) {
      return { label: "your last commit", text: last };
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
