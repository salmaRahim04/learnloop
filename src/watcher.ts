import * as vscode from "vscode";
import { diffStats } from "./git";

/** One chunk of at least this many lines arriving at once looks like an AI edit or a paste, not typing. */
const BURST_LINES = 5;
/** A file written on disk while it is not open in an editor (agents like Claude Code or Cursor). */
const DISK_WRITE_WEIGHT = 10;
/** Wait for the AI to finish before asking. */
const QUIET_MS = 40_000; // agents often pause between file writes
/** Never ask more often than this. */
const COOLDOWN_MS = 20 * 60_000;
const IGNORED_PATH = /[\\/](node_modules|\.git|dist|out|build|\.next|coverage|target|__pycache__|\.venv)[\\/]/;

/**
 * Notices big changes that probably came from an AI assistant and offers a lesson.
 * Signals are cheap (editor events, file writes); git then confirms the size of the real change.
 */
export class ChangeWatcher implements vscode.Disposable {
  private readonly pending = new Map<string, number>(); // workspace folder → signal size
  private readonly baseline = new Map<string, number>(); // workspace folder → insertions already offered
  private timer: NodeJS.Timeout | undefined;
  private lastOfferAt = 0;
  private snoozeUntil = 0;
  private asking = false;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly learn: (folder: vscode.WorkspaceFolder) => Promise<void>,
    private readonly log: (line: string) => void = () => undefined,
  ) {
    const files = vscode.workspace.createFileSystemWatcher("**/*", false, false, true);
    this.disposables.push(
      files,
      files.onDidCreate((uri) => this.onDiskWrite(uri)),
      files.onDidChange((uri) => this.onDiskWrite(uri)),
      vscode.workspace.onDidChangeTextDocument((e) => this.onEdit(e)),
      vscode.window.onDidChangeWindowState((s) => s.focused && this.pending.size && this.schedule()),
      vscode.workspace.onDidChangeWorkspaceFolders((e) => e.added.forEach((f) => void this.prime(f.uri.fsPath))),
    );
    // Work that was already uncommitted when VS Code opened is not "just changed".
    (vscode.workspace.workspaceFolders ?? []).forEach((f) => void this.prime(f.uri.fsPath));
  }

  private async prime(key: string): Promise<void> {
    const stats = await diffStats(key).catch(() => null);
    if (stats && !this.baseline.has(key)) this.baseline.set(key, stats.insertions);
  }

  /** Call after a lesson was made from the current changes, so they are not offered again. */
  markLearned(folder: vscode.WorkspaceFolder): void {
    void diffStats(folder.uri.fsPath)
      .then((stats) => stats && this.baseline.set(folder.uri.fsPath, stats.insertions))
      .catch(() => undefined);
  }

  private enabled(): boolean {
    return vscode.workspace.getConfiguration("learnloop").get<boolean>("suggestLessons", true);
  }

  private onEdit(e: vscode.TextDocumentChangeEvent): void {
    if (!this.enabled() || e.document.uri.scheme !== "file") return;
    if (e.reason === vscode.TextDocumentChangeReason.Undo || e.reason === vscode.TextDocumentChangeReason.Redo) return;
    let lines = 0;
    for (const change of e.contentChanges) {
      const n = change.text.split("\n").length - 1;
      if (n >= BURST_LINES) lines += n;
    }
    if (lines) this.add(e.document.uri, lines);
  }

  private onDiskWrite(uri: vscode.Uri): void {
    if (!this.enabled() || uri.scheme !== "file" || IGNORED_PATH.test(uri.fsPath)) return;
    // Open documents are covered by onEdit (VS Code reloads them as one big change).
    if (vscode.workspace.textDocuments.some((d) => d.uri.toString() === uri.toString())) return;
    this.add(uri, DISK_WRITE_WEIGHT);
  }

  private add(uri: vscode.Uri, weight: number): void {
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    if (!folder) return;
    const key = folder.uri.fsPath;
    this.pending.set(key, (this.pending.get(key) ?? 0) + weight);
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.evaluate(), QUIET_MS);
  }

  private async evaluate(): Promise<void> {
    if (!this.enabled() || this.asking) return;
    if (!vscode.window.state.focused && process.env.LEARNLOOP_DEV_IGNORE_FOCUS !== "1") {
      this.log("Change watcher: big change noticed; will ask when this window is focused again.");
      return; // focus regained → schedule() again
    }
    const now = Date.now();
    if (now < this.snoozeUntil || now - this.lastOfferAt < COOLDOWN_MS) {
      this.pending.clear();
      return;
    }
    const minLines = vscode.workspace.getConfiguration("learnloop").get<number>("suggestMinLines", 30);
    const candidates = [...this.pending.entries()].sort((a, b) => b[1] - a[1]);
    this.pending.clear();

    for (const [key, signal] of candidates) {
      if (signal < BURST_LINES) continue;
      const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.fsPath === key);
      if (!folder) continue;
      const stats = await diffStats(key).catch(() => null);
      if (!stats) continue; // not a git repo
      if (!this.baseline.has(key)) {
        this.baseline.set(key, stats.insertions); // not primed yet: start counting from now
        continue;
      }
      const seen = Math.min(this.baseline.get(key)!, stats.insertions); // after a commit the diff shrinks
      this.baseline.set(key, seen);
      this.log(`Change watcher: ${folder.name} has ${stats.files} changed files, +${stats.insertions} lines (${stats.insertions - seen} new, threshold ${minLines}).`);
      if (stats.insertions - seen < minLines) continue;
      await this.offer(folder, stats.files, stats.insertions);
      return;
    }
  }

  private async offer(folder: vscode.WorkspaceFolder, files: number, insertions: number): Promise<void> {
    this.asking = true;
    this.lastOfferAt = Date.now();
    this.baseline.set(folder.uri.fsPath, insertions); // don't offer the same change twice
    try {
      const where = (vscode.workspace.workspaceFolders?.length ?? 0) > 1 ? ` in ${folder.name}` : "";
      const choice = await vscode.window.showInformationMessage(
        `LearnLoop: ${files} file${files === 1 ? "" : "s"} just changed${where} (+${insertions} lines). Turn it into a 2-minute lesson?`,
        "Learn from it",
        "Not now",
        "Don't suggest again",
      );
      if (choice === "Learn from it") {
        await this.learn(folder);
      } else if (choice === "Don't suggest again") {
        await vscode.workspace.getConfiguration("learnloop").update("suggestLessons", false, vscode.ConfigurationTarget.Global);
        void vscode.window.showInformationMessage("LearnLoop won't suggest lessons anymore. Turn it back on with the “learnloop.suggestLessons” setting.");
      } else {
        this.snoozeUntil = Date.now() + 60 * 60_000;
      }
    } finally {
      this.asking = false;
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
  }
}
