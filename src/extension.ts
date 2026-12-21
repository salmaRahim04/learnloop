import * as os from "os";
import * as vscode from "vscode";
import { captureChanges } from "./git";
import { cutCode, Shrink } from "./fit";
import { ChangedFile, fingerprint, pickChanges } from "./pick";
import { API_KEY_SECRET, checkAnswer, generateLesson, gradeExplanation } from "./llm";
import { buildUserPrompt, Level } from "./prompts";
import { normalizeLesson } from "./schema";
import { ConceptStore, StoredConcept } from "./store";
import { LearnPanel, openExerciseDocument } from "./panel";
import { NotesServer } from "./webapp";
import { SAMPLE_LESSON } from "./sample";
import { ChangeWatcher } from "./watcher";
import { exerciseCode, exerciseId, ExerciseLensProvider, findExerciseDocument } from "./exercise";
import { AnswerCheck } from "./schema";
import { ankiExport } from "./anki";

const LAST_REMINDER = "learnloop.lastReminderDay";
const WELCOMED = "learnloop.welcomed";

export function activate(context: vscode.ExtensionContext): void {
  const store = new ConceptStore(context.globalState);

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = "learnloop.openDashboard";
  const refreshStatus = () => {
    const due = store.due().length;
    status.text = due ? `$(mortar-board) ${due} to review` : "$(mortar-board) LearnLoop";
    status.tooltip = due ? "LearnLoop: open your dashboard and start the daily review" : "LearnLoop: open your dashboard";
    status.show();
  };
  refreshStatus();
  context.subscriptions.push(status);

  const log = vscode.window.createOutputChannel("LearnLoop");

  /** AI feedback on an exercise answer. */
  const check = (concept: StoredConcept, answer: string): Promise<AnswerCheck> => {
    const cancel = new vscode.CancellationTokenSource();
    const timeout = setTimeout(() => cancel.cancel(), 90_000);
    return checkAnswer(
      context.secrets,
      { concept: concept.name, language: concept.language, task: concept.exercise.task, solution: concept.exercise.solution, answer },
      cancel.token,
    ).finally(() => {
      clearTimeout(timeout);
      cancel.dispose();
    });
  };

  const notes = new NotesServer(
    vscode.Uri.joinPath(context.extensionUri, "media").fsPath,
    store,
    vscode.workspace.getConfiguration("learnloop").get<number>("webPort", 4747),
    log,
    (concept) => openExerciseDocument(concept, "starter"),
    check,
  );
  context.subscriptions.push(log, notes);
  void notes.start();

  /** Files that already gave a lesson, so the next one on the same change moves on to others. */
  const TAUGHT_KEY = "learnloop.taughtFiles";

  const learn = async (source: string, code: string | ChangedFile[], fileHint?: string) => {
    const config = vscode.workspace.getConfiguration("learnloop");
    const maxChars = config.get<number>("maxDiffChars", 60000);
    const taught = new Set(context.workspaceState.get<string[]>(TAUGHT_KEY, []));
    const shrink: Shrink =
      typeof code === "string" ? (max) => ({ text: cutCode(code, max), files: [] }) : (max) => pickChanges(code, max, taught);
    const total = typeof code === "string" ? code.length : pickChanges(code, Infinity).text.length;
    const panel = LearnPanel.show(context, store);
    panel.setState({ mode: "loading", message: `Reading ${source} and preparing a lesson…` });

    try {
      const { lesson, providerLabel, sent } = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: "LearnLoop is writing your lesson…", cancellable: true },
        (_progress, token) =>
          generateLesson(
            context.secrets,
            shrink,
            maxChars,
            (part) =>
              buildUserPrompt({
                source: fileHint ? `${source} (${fileHint})` : source,
                code: part,
                level: currentLevel(),
                knownConcepts: store.knownNames(),
                truncated: part.length < total,
              }),
            token,
          ),
      );

      // The AI can still pick a concept the developer marked as known: drop it.
      const concepts = normalizeLesson(lesson).concepts.filter((c) => !store.isMarkedKnown(c.name));
      const partial = sent.text.length < total;
      const markTaught = async (done: (f: ChangedFile) => boolean) => {
        if (typeof code === "string") return;
        const next = new Set([...taught, ...code.filter(done).map(fingerprint)]);
        await context.workspaceState.update(TAUGHT_KEY, [...next].slice(-500));
      };
      if (concepts.length === 0) {
        await markTaught((f) => sent.files.includes(f.path));
        panel.setState({
          mode: "error",
          title: "Nothing new here",
          message:
            "This code is either simple, or it only uses concepts you already know. 🎉" +
            (partial && typeof code !== "string" ? " The change is big, so try again to look at its other files." : ""),
        });
        return;
      }
      const { added, merged } = await store.addMany(concepts, source);
      await markTaught((f) =>
        concepts.some((c) => c.file && (f.path === c.file || f.path.endsWith(`/${c.file}`) || c.file.endsWith(`/${f.path}`))),
      );
      const notes = [
        merged.length
          ? `${merged.map((c) => `“${c.name}”`).join(" and ")} ${merged.length > 1 ? "were" : "was"} already in your deck: this lesson strengthened the same card (new questions, your newest code example) instead of making a second one. It comes back in tomorrow's review.`
          : "",
        partial ? partialNote(code, sent.files, source) : "",
      ].filter(Boolean);
      panel.setState({
        mode: "lesson",
        concepts: [...added, ...merged],
        providerLabel,
        source,
        note: notes.length ? notes.join("\n\n") : undefined,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      panel.setState({ mode: "error", title: "Something went wrong", message });
    }
  };

  const learnFromFolder = async (folder: vscode.WorkspaceFolder) => {
    try {
      const changes = await captureChanges(folder.uri.fsPath);
      if (!changes) {
        void vscode.window.showInformationMessage("LearnLoop: no changes found (no uncommitted changes and no commits).");
        return;
      }
      watcher.markLearned(folder);
      await learn(changes.label, changes.files);
    } catch (error) {
      void vscode.window.showErrorMessage(`LearnLoop: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const watcher = new ChangeWatcher(learnFromFolder, (line) => log.appendLine(line));

  const conceptById = (id: unknown) => (typeof id === "string" ? store.all().find((c) => c.id === id) : undefined);

  context.subscriptions.push(
    watcher,
    vscode.languages.registerCodeLensProvider([{ scheme: "untitled" }, { scheme: "file" }], new ExerciseLensProvider()),

    vscode.commands.registerCommand("learnloop.learnFromChanges", async (folderUri?: vscode.Uri) => {
      const folder = folderUri instanceof vscode.Uri ? vscode.workspace.getWorkspaceFolder(folderUri) : await pickFolder();
      if (folder) await learnFromFolder(folder);
    }),

    vscode.commands.registerCommand("learnloop.trySample", async () => {
      const existing = store.all().find((c) => c.name.toLowerCase() === SAMPLE_LESSON.name.toLowerCase());
      const concepts = existing ? [existing] : (await store.addMany([SAMPLE_LESSON], "the sample lesson")).added;
      LearnPanel.show(context, store).setState({
        mode: "lesson",
        concepts,
        providerLabel: "Sample lesson",
        source: "a sample change",
        note: "This is a built-in example, so no AI was used. To learn from your own code, let your AI assistant change something, then run “LearnLoop: Learn from my latest changes”, or wait for LearnLoop to offer it.",
      });
    }),

    vscode.commands.registerCommand("learnloop.checkExercise", async (id?: string) => {
      const doc = findExerciseDocument(typeof id === "string" ? id : undefined);
      const concept = conceptById(doc && exerciseId(doc.lineAt(0).text));
      if (!doc || !concept) {
        void vscode.window.showInformationMessage(
          "LearnLoop: open the exercise first (“Open in editor” in a lesson), write your answer, then check it.",
        );
        return;
      }
      const answer = exerciseCode(doc.getText());
      if (!answer || answer === concept.exercise.starterCode.trim()) {
        void vscode.window.showInformationMessage("LearnLoop: write your answer below the comments first, then check it.");
        return;
      }
      let result: AnswerCheck;
      try {
        result = await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Notification, title: "LearnLoop is checking your answer…" },
          () => check(concept, answer),
        );
      } catch (error) {
        void vscode.window.showErrorMessage(`LearnLoop: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      const feedback = result.feedback.replace(/`/g, "");
      if (result.verdict === "correct") {
        await store.addAttempt(concept.id, answer, { verdict: result.verdict, feedback: result.feedback });
        const choice = await vscode.window.showInformationMessage(`✅ Correct! ${feedback} (Saved as done.)`, "Compare with the correction");
        if (choice) await openExerciseDocument(concept, "solution");
        return;
      }
      const title = result.verdict === "almost" ? "🟡 Almost there." : "❌ Not yet.";
      const choice = await vscode.window.showWarningMessage(`${title} ${feedback}`, ...(result.hint ? ["Show hint"] : []), "Show the correction");
      if (choice === "Show hint") {
        void vscode.window.showInformationMessage(`💡 ${result.hint.replace(/`/g, "")}`);
      } else if (choice === "Show the correction") {
        await openExerciseDocument(concept, "solution");
      }
    }),

    // Internal (used by the panel): grades an "Explain it back" answer and saves it.
    vscode.commands.registerCommand("learnloop.gradeExplanation", async (id: string, text: string) => {
      const concept = conceptById(id);
      if (!concept) throw new Error("This concept is no longer in your deck.");
      if (typeof text !== "string" || !text.trim()) throw new Error("Write your explanation first.");
      const cancel = new vscode.CancellationTokenSource();
      const timeout = setTimeout(() => cancel.cancel(), 90_000);
      try {
        const grade = await gradeExplanation(
          context.secrets,
          { name: concept.name, language: concept.language, summary: concept.summary, explanation: concept.explanation, text: text.slice(0, 2000) },
          cancel.token,
        );
        await store.addExplanation(concept.id, { text: text.slice(0, 2000), verdict: grade.verdict, feedback: grade.feedback, at: Date.now() });
        return grade;
      } finally {
        clearTimeout(timeout);
        cancel.dispose();
      }
    }),

    vscode.commands.registerCommand("learnloop.exportAnki", async () => {
      const concepts = store.all();
      if (!concepts.length) {
        void vscode.window.showInformationMessage("LearnLoop: your deck is empty. Learn something first, or try the sample lesson.");
        return;
      }
      const target = await vscode.window.showSaveDialog({
        title: "Export your LearnLoop deck for Anki",
        defaultUri: vscode.Uri.joinPath(vscode.Uri.file(os.homedir()), "learnloop-anki.txt"),
        filters: { "Anki import file": ["txt"] },
      });
      if (!target) return;
      await vscode.workspace.fs.writeFile(target, Buffer.from(ankiExport(concepts), "utf8"));
      const cards = concepts.reduce((n, c) => n + c.quiz.length + (c.exercise?.solution ? 1 : 0), 0);
      void vscode.window.showInformationMessage(
        `LearnLoop: ${cards} cards exported. In Anki: File → Import, then pick ${target.path.split("/").pop()}.`,
      );
    }),

    vscode.commands.registerCommand("learnloop.showHint", (id?: string) => {
      const doc = findExerciseDocument(typeof id === "string" ? id : undefined);
      const concept = conceptById(id) ?? conceptById(doc && exerciseId(doc.lineAt(0).text));
      if (!concept) {
        void vscode.window.showInformationMessage("LearnLoop: open an exercise first (“Open in editor” in a lesson).");
        return;
      }
      void vscode.window.showInformationMessage(`💡 ${concept.exercise.hint.replace(/`/g, "")}`);
    }),

    vscode.commands.registerCommand("learnloop.learnFromSelection", async () => {
      const editor = vscode.window.activeTextEditor;
      const text = editor?.document.getText(editor.selection);
      if (!editor || !text?.trim()) {
        void vscode.window.showInformationMessage("LearnLoop: select some code first.");
        return;
      }
      await learn("the selected code", text, vscode.workspace.asRelativePath(editor.document.uri));
    }),

    vscode.commands.registerCommand("learnloop.openDashboard", (notice?: string) => {
      LearnPanel.show(context, store).setState({
        mode: "home",
        level: currentLevel(),
        stats: store.stats(),
        recent: store.recent(),
        notice: typeof notice === "string" ? notice : undefined,
      });
    }),

    vscode.commands.registerCommand("learnloop.dailyReview", (all?: boolean) => {
      const practice = all === true;
      const concepts = practice ? shuffle(store.all()) : store.due();
      if (concepts.length === 0) {
        void vscode.commands.executeCommand(
          "learnloop.openDashboard",
          store.all().length ? "Nothing due today. You're all caught up! ✅" : undefined,
        );
        return;
      }
      LearnPanel.show(context, store).setState({
        mode: "review",
        concepts,
        total: store.all().length,
        practice,
        streak: store.stats().streak,
      });
    }),

    vscode.commands.registerCommand("learnloop.openNotesApp", async () => {
      // If another window already serves the port, start() fails but the URL still works.
      await notes.start();
      await vscode.env.openExternal(vscode.Uri.parse(notes.url));
    }),

    vscode.commands.registerCommand("learnloop.saveExerciseDone", async (exId?: string) => {
      const doc = findExerciseDocument(typeof exId === "string" ? exId : undefined);
      const id = doc && exerciseId(doc.lineAt(0).text);
      if (!doc || !id) {
        void vscode.window.showInformationMessage(
          "LearnLoop: open an exercise first (“Open in editor” in a lesson), write your code, then run this again.",
        );
        return;
      }
      const concept = await store.addAttempt(id, exerciseCode(doc.getText()));
      if (!concept) {
        void vscode.window.showWarningMessage("LearnLoop: this exercise's concept is no longer in your deck.");
        return;
      }
      const choice = await vscode.window.showInformationMessage(
        `LearnLoop: exercise “${concept.name}” saved. 🎉`,
        "Open notes app",
      );
      if (choice) void vscode.commands.executeCommand("learnloop.openNotesApp");
    }),

    vscode.commands.registerCommand("learnloop.setApiKey", async () => {
      const key = await vscode.window.showInputBox({
        title: "Anthropic API key",
        prompt: "Stored in VS Code's secret storage. Create one at console.anthropic.com.",
        password: true,
        ignoreFocusOut: true,
        validateInput: (v) => (v.trim().startsWith("sk-ant-") ? undefined : "Anthropic keys start with sk-ant-"),
      });
      if (!key) return;
      await context.secrets.store(API_KEY_SECRET, key.trim());
      void vscode.window.showInformationMessage("LearnLoop: API key saved.");
    }),

    vscode.commands.registerCommand("learnloop.clearApiKey", async () => {
      await context.secrets.delete(API_KEY_SECRET);
      void vscode.window.showInformationMessage("LearnLoop: API key removed.");
    }),

    store.onDidChange(refreshStatus),
    // Concepts become due at midnight; re-check when the window regains focus.
    vscode.window.onDidChangeWindowState((s) => {
      if (s.focused) refreshStatus();
    }),
  );

  const timer = setInterval(refreshStatus, 10 * 60_000);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  // First run: show the welcome screen once, with the sample lesson button.
  if (!context.globalState.get(WELCOMED)) {
    void context.globalState.update(WELCOMED, true);
    if (store.all().length === 0) void vscode.commands.executeCommand("learnloop.openDashboard");
  }

  void maybeRemind(context, store);
}

async function maybeRemind(context: vscode.ExtensionContext, store: ConceptStore): Promise<void> {
  if (!vscode.workspace.getConfiguration("learnloop").get<boolean>("dailyReminder", true)) return;
  const today = new Date().toDateString();
  if (context.globalState.get(LAST_REMINDER) === today) return;
  const due = store.due().length;
  if (due === 0) return;
  await context.globalState.update(LAST_REMINDER, today);
  const choice = await vscode.window.showInformationMessage(
    `LearnLoop: ${due} concept${due > 1 ? "s" : ""} to review today (about ${Math.max(1, Math.round(due * 0.5))} min).`,
    "Review now",
    "Later",
  );
  if (choice === "Review now") {
    void vscode.commands.executeCommand("learnloop.dailyReview");
  }
}

async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) {
    void vscode.window.showInformationMessage("LearnLoop: open a project folder first.");
    return undefined;
  }
  if (folders.length === 1) return folders[0];
  const active = vscode.window.activeTextEditor?.document.uri;
  const fromEditor = active && vscode.workspace.getWorkspaceFolder(active);
  return fromEditor ?? vscode.window.showWorkspaceFolderPick({ placeHolder: "Which project should LearnLoop read?" });
}

function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function deactivate(): void {}

/** Tells the developer which part of a big change the lesson comes from. */
function partialNote(code: string | ChangedFile[], used: string[], source: string): string {
  if (typeof code === "string") return "The selection was large, so only its beginning was used.";
  const names = used.slice(0, 3).map((f) => `\`${f}\``).join(", ");
  const more = used.length > 3 ? ` and ${used.length - 3} more` : "";
  return `There are ${code.length} changed ${code.length > 1 ? "files" : "file"} in ${source}, so this lesson uses the most instructive parts: ${names}${more}. Run “Learn from my latest changes” again for a lesson on the rest.`;
}

function currentLevel(): Level {
  return vscode.workspace.getConfiguration("learnloop").get<Level>("level", "junior");
}
