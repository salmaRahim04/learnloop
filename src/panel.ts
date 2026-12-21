import * as vscode from "vscode";
import { ConceptStore, ConceptSummary, DeckStats, StoredConcept } from "./store";

export type PanelState =
  | { mode: "loading"; message: string }
  | { mode: "error"; message: string; title?: string }
  | { mode: "home"; level: string; stats: DeckStats; recent: ConceptSummary[]; notice?: string }
  | { mode: "lesson"; concepts: StoredConcept[]; providerLabel: string; source: string; note?: string }
  | { mode: "review"; concepts: StoredConcept[]; total: number; practice: boolean; streak: number };

type FromWebview =
  | { type: "reviewAnswer"; id: string; correct: boolean }
  | { type: "reviewFinished"; practice: boolean }
  | { type: "openExercise"; id: string; which: "starter" | "solution" }
  | { type: "startReview"; all?: boolean }
  | { type: "learnChanges" }
  | { type: "trySample" }
  | { type: "checkExercise"; id: string }
  | { type: "explain"; id: string; text: string }
  | { type: "home" }
  | { type: "forget"; id: string; known: boolean }
  | { type: "setLevel"; level: string }
  | { type: "openNotesApp" }
  | { type: "copy"; text: string }
  | { type: "ready" };

/** Single reusable side panel that shows lessons and the daily review. */
export class LearnPanel {
  private static current: LearnPanel | undefined;
  private state: PanelState = { mode: "loading", message: "Loading…" };
  private ready = false;

  static show(context: vscode.ExtensionContext, store: ConceptStore): LearnPanel {
    if (LearnPanel.current) {
      LearnPanel.current.panel.reveal(vscode.ViewColumn.Beside, true);
      return LearnPanel.current;
    }
    const panel = vscode.window.createWebviewPanel(
      "learnloop",
      "LearnLoop",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "media")],
      },
    );
    LearnPanel.current = new LearnPanel(panel, context, store);
    return LearnPanel.current;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly context: vscode.ExtensionContext,
    private readonly store: ConceptStore,
  ) {
    panel.webview.html = this.html();
    panel.onDidDispose(() => (LearnPanel.current = undefined));
    panel.webview.onDidReceiveMessage((msg: FromWebview) => this.onMessage(msg));
  }

  setState(state: PanelState): void {
    this.state = state;
    if (this.ready) {
      void this.panel.webview.postMessage({ type: "state", state });
    }
  }

  private async onMessage(msg: FromWebview): Promise<void> {
    switch (msg.type) {
      case "ready":
        this.ready = true;
        void this.panel.webview.postMessage({ type: "state", state: this.state });
        break;
      case "reviewAnswer":
        await this.store.review(msg.id, msg.correct);
        break;
      case "reviewFinished":
        if (!msg.practice) await this.store.recordReviewDay();
        break;
      case "startReview":
        void vscode.commands.executeCommand("learnloop.dailyReview", msg.all === true);
        break;
      case "learnChanges":
        void vscode.commands.executeCommand("learnloop.learnFromChanges");
        break;
      case "trySample":
        void vscode.commands.executeCommand("learnloop.trySample");
        break;
      case "explain": {
        try {
          const result = await vscode.commands.executeCommand("learnloop.gradeExplanation", msg.id, msg.text);
          void this.panel.webview.postMessage({ type: "explainResult", id: msg.id, result });
        } catch (error) {
          void this.panel.webview.postMessage({ type: "explainResult", id: msg.id, error: error instanceof Error ? error.message : String(error) });
        }
        break;
      }
      case "checkExercise":
        void vscode.commands.executeCommand("learnloop.checkExercise", msg.id);
        break;
      case "home":
        void vscode.commands.executeCommand("learnloop.openDashboard");
        break;
      case "setLevel":
        if (["beginner", "junior", "intermediate", "advanced"].includes(msg.level)) {
          await vscode.workspace.getConfiguration("learnloop").update("level", msg.level, vscode.ConfigurationTarget.Global);
        }
        break;
      case "forget":
        await this.forget(msg.id, msg.known);
        break;
      case "openNotesApp":
        void vscode.commands.executeCommand("learnloop.openNotesApp");
        break;
      case "copy":
        await vscode.env.clipboard.writeText(msg.text);
        break;
      case "openExercise": {
        const concept = this.store.all().find((c) => c.id === msg.id) ?? this.findInState(msg.id);
        if (!concept) return;
        await openExerciseDocument(concept, msg.which);
        break;
      }
    }
  }

  /** "Delete card" or "I already know this", from a lesson or a review. */
  private async forget(id: string, known: boolean): Promise<void> {
    const concept = this.store.all().find((c) => c.id === id);
    if (!concept) return;
    const action = known ? "I know it" : "Delete";
    const answer = await vscode.window.showWarningMessage(
      known ? `Remove “${concept.name}” from your deck as already known?` : `Delete the card “${concept.name}”?`,
      {
        modal: true,
        detail: known
          ? "It won't come back in your reviews, and LearnLoop won't teach it again."
          : "It won't come back in your reviews. Its notes and exercise answers are deleted too. A future lesson can teach it again.",
      },
      action,
    );
    if (answer !== action) return;
    if (known) await this.store.markKnown(id);
    else await this.store.remove(id);

    const message = known ? `“${concept.name}” is marked as known.` : `“${concept.name}” was deleted.`;
    if ("concepts" in this.state) {
      const left = this.state.concepts.filter((c) => c.id !== id);
      if (left.length) {
        this.setState({ ...this.state, concepts: left } as PanelState);
        void vscode.window.showInformationMessage(`LearnLoop: ${message}`);
        return;
      }
    }
    void vscode.commands.executeCommand("learnloop.openDashboard", message);
  }

  private findInState(id: string): StoredConcept | undefined {
    return "concepts" in this.state ? this.state.concepts.find((c) => c.id === id) : undefined;
  }

  private html(): string {
    const webview = this.panel.webview;
    const media = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "media", file));
    const nonce = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${media("panel.css")}" rel="stylesheet">
  <title>LearnLoop</title>
</head>
<body>
  <main id="app"></main>
  <script nonce="${nonce}" src="${media("panel.js")}"></script>
</body>
</html>`;
  }
}

/** Opens an exercise (or its solution) in a new untitled editor tab. */
export async function openExerciseDocument(concept: StoredConcept, which: "starter" | "solution"): Promise<void> {
  const language = guessLanguageId(concept.language);
  const c = commentPrefix(language);
  const task = `${c} ${concept.exercise.task.replace(/\n/g, `\n${c} `)}`;
  // The id in the first line lets "Save exercise as done" find the concept again.
  const header =
    which === "starter"
      ? `${c} LearnLoop exercise [${concept.id}]: ${concept.name}\n${task}\n${c} Write your answer below, then click “✅ Check my answer” above (or “💾 Save as done”).\n\n`
      : `${c} LearnLoop solution: ${concept.name}\n${task}\n\n`;
  const body = which === "starter" ? concept.exercise.starterCode : concept.exercise.solution;
  const doc = await vscode.workspace.openTextDocument({ content: header + body, language });
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
}

function guessLanguageId(language: string): string {
  const l = language.toLowerCase();
  const map: [RegExp, string][] = [
    [/typescript|tsx|angular/, "typescript"],
    [/javascript|react|node|vue|jsx/, "javascript"],
    [/python|django|flask|fastapi/, "python"],
    [/java\b|spring/, "java"],
    [/c#|csharp|\.net/, "csharp"],
    [/go(lang)?\b/, "go"],
    [/rust/, "rust"],
    [/sql/, "sql"],
    [/php|laravel/, "php"],
    [/ruby|rails/, "ruby"],
    [/kotlin/, "kotlin"],
    [/swift/, "swift"],
    [/css/, "css"],
    [/html/, "html"],
    [/bash|shell/, "shellscript"],
  ];
  return map.find(([re]) => re.test(l))?.[1] ?? "plaintext";
}

function commentPrefix(languageId: string): string {
  if (["python", "ruby", "shellscript"].includes(languageId)) return "#";
  if (languageId === "sql") return "--";
  if (languageId === "plaintext") return "";
  return "//";
}
