import * as http from "http";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { ConceptStore, StoredConcept } from "./store";
import { AnswerCheck } from "./schema";
import { ankiExport } from "./anki";

const STATIC: Record<string, { file: string; type: string }> = {
  "/": { file: "app.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/app.css": { file: "app.css", type: "text/css; charset=utf-8" },
};

const MAX_BODY = 1_000_000;

/**
 * The notes app: a small web page on http://127.0.0.1:<port> that lists every concept
 * with your notes and the exercises you finished. It reads and writes the same
 * concept store as the extension, so it only runs while VS Code is open.
 */
export class NotesServer implements vscode.Disposable {
  private server: http.Server | undefined;
  private listening = false;

  constructor(
    private readonly mediaDir: string,
    private readonly store: ConceptStore,
    readonly port: number,
    private readonly log: vscode.OutputChannel,
    /** Opens the exercise in a VS Code editor tab ("Open in editor" on the page). */
    private readonly openInEditor?: (concept: StoredConcept) => Promise<void>,
    /** AI feedback on an exercise answer ("Check my answer" on the page). */
    private readonly checkAnswer?: (concept: StoredConcept, answer: string) => Promise<AnswerCheck>,
  ) {}

  get url(): string {
    return `http://127.0.0.1:${this.port}/`;
  }

  get isRunning(): boolean {
    return this.listening;
  }

  start(): Promise<boolean> {
    if (this.listening) return Promise.resolve(true);
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        this.handle(req, res).catch((error) => {
          this.log.appendLine(`Notes app error: ${error instanceof Error ? error.stack : String(error)}`);
          if (!res.headersSent) send(res, 500, { error: "Internal error" });
          else res.end();
        });
      });
      server.once("error", (error: NodeJS.ErrnoException) => {
        // Another VS Code window usually holds the port already; its server serves the same data.
        this.log.appendLine(
          error.code === "EADDRINUSE"
            ? `Notes app: port ${this.port} is already in use (probably another VS Code window). Using that one.`
            : `Notes app could not start: ${error.message}`,
        );
        resolve(false);
      });
      server.listen(this.port, "127.0.0.1", () => {
        this.server = server;
        this.listening = true;
        this.log.appendLine(`Notes app running at ${this.url}`);
        resolve(true);
      });
    });
  }

  dispose(): void {
    this.server?.close();
    this.server = undefined;
    this.listening = false;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // Only answer requests addressed to this server by name, which blocks DNS-rebinding pages.
    const allowedHosts = [`127.0.0.1:${this.port}`, `localhost:${this.port}`];
    if (!allowedHosts.includes(req.headers.host ?? "")) {
      send(res, 403, { error: "Forbidden host" });
      return;
    }

    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const method = req.method ?? "GET";

    if (method === "GET" && STATIC[url.pathname]) {
      const { file, type } = STATIC[url.pathname];
      const body = await fs.readFile(path.join(this.mediaDir, file));
      res.writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'",
      });
      res.end(body);
      return;
    }

    if (method === "GET" && url.pathname === "/api/concepts") {
      send(res, 200, { concepts: this.store.all().map(toApi), stats: this.store.stats(), theme: vscodeTheme() });
      return;
    }

    if (method === "GET" && url.pathname === "/api/export/anki") {
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="learnloop-anki.txt"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(ankiExport(this.store.all()));
      return;
    }

    if (method !== "POST") return send(res, 404, { error: "Not found" });

    // Writes must come from the app's own page: other websites can't send these headers.
    const origin = req.headers.origin;
    if (origin && !allowedHosts.some((h) => origin === `http://${h}`)) {
      send(res, 403, { error: "Forbidden origin" });
      return;
    }
    if (!(req.headers["content-type"] ?? "").startsWith("application/json")) {
      send(res, 415, { error: "Expected application/json" });
      return;
    }

    if (url.pathname === "/api/review-day") {
      await this.store.recordReviewDay();
      send(res, 200, { stats: this.store.stats() });
      return;
    }

    const open = url.pathname.match(/^\/api\/concepts\/([^/]+)\/open$/);
    if (open) {
      const concept = this.store.all().find((c) => c.id === decodeURIComponent(open[1]));
      if (!concept) return send(res, 404, { error: "No such concept" });
      if (!this.openInEditor) return send(res, 501, { error: "Not available" });
      await this.openInEditor(concept);
      send(res, 200, { ok: true });
      return;
    }

    const forget = url.pathname.match(/^\/api\/concepts\/([^/]+)\/forget$/);
    if (forget) {
      const body = await readJson(req);
      const id = decodeURIComponent(forget[1]);
      const done = body?.known === true ? Boolean(await this.store.markKnown(id)) : await this.store.remove(id);
      if (!done) return send(res, 404, { error: "No such concept" });
      send(res, 200, { ok: true, stats: this.store.stats() });
      return;
    }

    const checkRoute = url.pathname.match(/^\/api\/concepts\/([^/]+)\/check$/);
    if (checkRoute) {
      const body = await readJson(req);
      const concept = this.store.all().find((c) => c.id === decodeURIComponent(checkRoute[1]));
      if (!concept) return send(res, 404, { error: "No such concept" });
      if (typeof body?.code !== "string" || !body.code.trim()) return send(res, 400, { error: "Write your answer first" });
      if (!this.checkAnswer) return send(res, 501, { error: "Not available" });
      let check: AnswerCheck;
      try {
        check = await this.checkAnswer(concept, body.code);
      } catch (error) {
        return send(res, 502, { error: error instanceof Error ? error.message : String(error) });
      }
      // A correct answer counts as a finished exercise.
      const saved =
        check.verdict === "correct"
          ? await this.store.addAttempt(concept.id, body.code, { verdict: check.verdict, feedback: check.feedback })
          : undefined;
      send(res, 200, { check, concept: saved ? toApi(saved) : undefined });
      return;
    }

    const match = url.pathname.match(/^\/api\/concepts\/([^/]+)\/(notes|attempts|review)$/);
    if (match) {
      const body = await readJson(req);
      const id = decodeURIComponent(match[1]);
      let concept: StoredConcept | undefined;
      if (match[2] === "notes") {
        if (typeof body?.notes !== "string") return send(res, 400, { error: "notes must be a string" });
        concept = await this.store.setNotes(id, body.notes);
      } else if (match[2] === "attempts") {
        if (typeof body?.code !== "string") return send(res, 400, { error: "code must be a string" });
        concept = await this.store.addAttempt(id, body.code);
      } else {
        if (typeof body?.correct !== "boolean") return send(res, 400, { error: "correct must be true or false" });
        concept = await this.store.review(id, body.correct);
      }
      if (!concept) return send(res, 404, { error: "No such concept" });
      send(res, 200, { concept: toApi(concept) });
      return;
    }

    send(res, 404, { error: "Not found" });
  }
}

function toApi(c: StoredConcept) {
  return {
    id: c.id,
    name: c.name,
    language: c.language,
    difficulty: c.difficulty,
    summary: c.summary,
    whyItMatters: c.whyItMatters,
    explanation: c.explanation,
    codeExcerpt: c.codeExcerpt,
    file: c.file,
    source: c.source,
    createdAt: c.createdAt,
    due: c.srs.due,
    mastered: c.srs.intervalDays >= 21,
    exercise: c.exercise,
    quiz: c.quiz,
    nextQuestion: c.nextQuestion,
    intervalDays: c.srs.intervalDays,
    notes: c.notes ?? "",
    attempts: c.attempts ?? [],
    docs: c.docs ?? [],
    explained: c.explained ?? [],
    timesSeen: c.timesSeen ?? 1,
  };
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
      } catch {
        resolve(undefined);
      }
    });
    req.on("error", reject);
  });
}

/** "dark" or "light", following VS Code's color theme so the page matches the LearnLoop panel. */
function vscodeTheme(): "dark" | "light" {
  const kind = vscode.window.activeColorTheme?.kind;
  return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast ? "dark" : "light";
}
