import * as vscode from "vscode";

/** First line of an exercise opened with "Open in editor" carries the concept id. */
const HEADER = /LearnLoop exercise \[([^\]]+)\]/;

export function exerciseId(text: string): string | undefined {
  return text.match(HEADER)?.[1];
}

/** The developer's code: everything after the comment header (which ends at the first blank line). */
export function exerciseCode(text: string): string {
  const split = text.indexOf("\n\n");
  return (split === -1 ? text : text.slice(split + 2)).trim();
}

/** The exercise document to act on: the one for `id` if given, else the active editor's. */
export function findExerciseDocument(id?: string): vscode.TextDocument | undefined {
  if (id) {
    return vscode.workspace.textDocuments.find((d) => !d.isClosed && exerciseId(d.lineAt(0).text) === id);
  }
  const doc = vscode.window.activeTextEditor?.document;
  return doc && exerciseId(doc.getText()) ? doc : undefined;
}

/** "Check my answer · Save as done · Hint" above the exercise header. */
export class ExerciseLensProvider implements vscode.CodeLensProvider {
  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (document.lineCount === 0) return [];
    const id = exerciseId(document.lineAt(0).text);
    if (!id) return [];
    const range = new vscode.Range(0, 0, 0, 0);
    return [
      new vscode.CodeLens(range, { title: "✅ Check my answer", command: "learnloop.checkExercise", arguments: [id], tooltip: "AI feedback, without giving away the solution" }),
      new vscode.CodeLens(range, { title: "💾 Save as done", command: "learnloop.saveExerciseDone", arguments: [id] }),
      new vscode.CodeLens(range, { title: "💡 Hint", command: "learnloop.showHint", arguments: [id] }),
    ];
  }
}
