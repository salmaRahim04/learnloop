import { StoredConcept } from "./store";

/**
 * The deck as an Anki import file (File → Import in Anki 2.1.55+): one Basic card per quiz
 * question and one per exercise, with HTML and tags (learnloop + the language).
 */
export function ankiExport(concepts: StoredConcept[]): string {
  const lines = ["#separator:tab", "#html:true", "#tags column:3", "#notetype:Basic"];
  for (const c of concepts) {
    const tags = ["learnloop", tag(c.language), tag(c.name)].filter(Boolean).join(" ");
    const title = `<b>${html(c.name)}</b> <small>(${html(c.language)})</small>`;
    for (const q of c.quiz) {
      const letters = q.choices.map((choice, i) => `${String.fromCharCode(65 + i)}. ${html(choice)}`).join("<br>");
      const front = `${title}<br><br>${html(q.question)}<br><br>${letters}`;
      const right = q.choices[q.answerIndex] ?? "";
      const back = `<b>${String.fromCharCode(65 + q.answerIndex)}. ${html(right)}</b><br><br>${html(q.explanation)}<br><br><i>${html(c.summary)}</i>`;
      lines.push(row(front, back, tags));
    }
    const ex = c.exercise;
    if (ex?.task && ex.solution) {
      const front = `${title}<br><br><b>Exercise:</b> ${html(ex.task)}<br><br><i>Hint: ${html(ex.hint)}</i>`;
      const back = `<pre><code>${escape(ex.solution)}</code></pre>`;
      lines.push(row(front, back, tags));
    }
  }
  return lines.join("\n") + "\n";
}

function row(...fields: string[]): string {
  // Fields can't hold raw tabs or newlines in this format.
  return fields.map((f) => f.replace(/\t/g, "  ").replace(/\r?\n/g, "<br>")).join("\t");
}

function escape(text: string): string {
  return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escaped text with `code` spans and line breaks. */
function html(text: string): string {
  return escape(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\r?\n/g, "<br>");
}

function tag(text: string): string {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
