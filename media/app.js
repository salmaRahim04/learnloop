// LearnLoop web companion. All text is set with textContent: lessons come from a model and notes from the user.
(() => {
  // Until VS Code tells us its theme (in /api/concepts), follow the system setting.
  document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  let concepts = [];
  let selectedId = new URLSearchParams(location.search).get("c");
  let filter = "all";
  let query = "";
  let stats = null;
  let session = null; // the memory-card run in progress
  let currentView = null;

  const $ = (sel) => document.querySelector(sel);
  const DAY = 24 * 60 * 60 * 1000;

  // ───────── DOM helpers ─────────
  /** Creates an element. Children may be strings, nodes, arrays or null (skipped). */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "style") el.style.cssText = v; // the CSP blocks style attributes, not the CSSOM
      else el.setAttribute(k, v === true ? "" : v);
    }
    append(el, children);
    return el;
  }
  function append(el, children) {
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  /** Replaces an element's content, skipping nulls and flattening arrays. */
  function fill(el, ...children) {
    el.replaceChildren();
    append(el, children);
  }

  // Lucide-style line icons.
  const ICONS = {
    logo: ["path:m15 10 5 5-5 5", "path:M4 4v7a4 4 0 0 0 4 4h12"],
    code: ["path:m16 18 6-6-6-6", "path:m8 6-6 6 6 6"],
    search: ["circle:11,11,8", "path:m21 21-4.3-4.3"],
    terminal: ["rect:3,3,18,18,2", "path:m7 11 2-2-2-2", "path:M11 13h4"],
    bulb: ["path:M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5", "path:M9 18h6", "path:M10 22h4"],
    edit: ["path:M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7", "path:M18.4 2.6a1 1 0 0 1 3 3l-9 9a2 2 0 0 1-.85.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.85z"],
    calendar: ["rect:3,4,18,18,2", "path:M16 2v4", "path:M8 2v4", "path:M3 10h18"],
    check: ["path:M20 6 9 17l-5-5"],
    x: ["path:M18 6 6 18", "path:m6 6 12 12"],
    trash: ["path:M3 6h18", "path:M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "path:M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
    chevron: ["path:m9 18 6-6-6-6"],
    copy: ["rect:8,8,14,14,2", "path:M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"],
    reset: ["path:M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "path:M3 3v5h5"],
    external: ["path:M15 3h6v6", "path:M10 14 21 3", "path:M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
    zap: ["path:M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"],
    file: ["path:M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "path:M14 2v4a2 2 0 0 0 2 2h4"],
    cards: ["rect:2,6,14,14,2", "path:M8 2h10a4 4 0 0 1 4 4v10"],
    arrow: ["path:M5 12h14", "path:m12 5 7 7-7 7"],
    book: ["path:M12 7v14", "path:M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"],
    download: ["path:M12 15V3", "path:M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "path:m7 10 5 5 5-5"],
    share: ["circle:18,5,3", "circle:6,12,3", "circle:18,19,3", "path:m8.59 13.51 6.83 3.98", "path:m15.41 6.51-6.82 3.98"],
  };
  function icon(name, cls = "") {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", `ic ${cls}`.trim());
    svg.setAttribute("aria-hidden", "true");
    for (const spec of ICONS[name] || []) {
      const [kind, data] = spec.split(":");
      const el = document.createElementNS(NS, kind);
      if (kind === "path") el.setAttribute("d", data);
      else if (kind === "circle") ["cx", "cy", "r"].forEach((a, i) => el.setAttribute(a, data.split(",")[i]));
      else if (kind === "rect") ["x", "y", "width", "height", "rx"].forEach((a, i) => el.setAttribute(a, data.split(",")[i]));
      svg.append(el);
    }
    return svg;
  }
  document.querySelectorAll("[data-icon]").forEach((el) => el.replaceWith(icon(el.dataset.icon)));

  /** Text with `code` spans. */
  function inline(text) {
    return (text || "").split(/(`[^`]+`)/).map((part) => (part.startsWith("`") && part.endsWith("`") && part.length > 1 ? h("code", { class: "inline" }, part.slice(1, -1)) : part));
  }
  /** Plain text with `code` spans and blank-line paragraphs. */
  function prose(text) {
    return (text || "").split(/\n\s*\n/).map((para) => h("p", {}, inline(para)));
  }

  // ───────── Code boxes ─────────
  const KEYWORDS = new Set(
    "const let var function return if else for while do switch case break continue new class extends import from export default async await try catch finally throw typeof instanceof in of this null undefined true false def lambda pass yield with as elif None True False self fn pub struct impl use mut match type interface enum public private protected static void int string bool select where join on group by order".split(" "),
  );
  const TOKEN = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/g;
  /** Light syntax colouring, built from text nodes only. */
  function highlight(code, language) {
    const hashComments = /python|ruby|shell|bash|yaml/i.test(language || "");
    const out = [];
    let last = 0;
    for (const m of code.matchAll(TOKEN)) {
      if (m.index > last) out.push(code.slice(last, m.index));
      const [text, comment, str, num, fn, word] = m;
      if (comment && (comment.startsWith("#") ? hashComments : true)) out.push(h("span", { class: "tok-c" }, text));
      else if (comment) out.push(text);
      else if (str) out.push(h("span", { class: "tok-s" }, text));
      else if (num) out.push(h("span", { class: "tok-n" }, text));
      else if (fn) out.push(h("span", { class: KEYWORDS.has(fn) ? "tok-k" : "tok-f" }, text));
      else if (word && KEYWORDS.has(word)) out.push(h("span", { class: "tok-k" }, text));
      else out.push(text);
      last = m.index + text.length;
    }
    if (last < code.length) out.push(code.slice(last));
    return out;
  }

  const lineNumbers = (text) => Array.from({ length: Math.max(1, text.split("\n").length) }, (_, i) => i + 1).join("\n");

  function fileExt(language) {
    const l = (language || "").toLowerCase();
    const map = [[/typescript|tsx|angular/, "ts"], [/javascript|react|node|vue|jsx/, "js"], [/python|django|flask/, "py"], [/java\b|spring/, "java"], [/c#|csharp/, "cs"], [/\bgo\b|golang/, "go"], [/rust/, "rs"], [/sql/, "sql"], [/php/, "php"], [/ruby|rails/, "rb"], [/kotlin/, "kt"], [/swift/, "swift"], [/css/, "css"], [/html/, "html"], [/bash|shell/, "sh"]];
    return map.find(([re]) => re.test(l))?.[1] ?? "txt";
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
      const label = btn.lastChild;
      const before = label.textContent;
      label.textContent = "Copied";
      setTimeout(() => (label.textContent = before), 1200);
    } catch {
      /* clipboard can be blocked; nothing else to do */
    }
  }

  /** Read-only code with a file header, line numbers and Copy. */
  function codeBox(code, filename, language, { wrap = false } = {}) {
    const copyBtn = h("button", { class: "btn small", type: "button" }, icon("copy", "sm"), h("span", {}, "Copy"));
    copyBtn.addEventListener("click", () => copyText(code, copyBtn));
    return h(
      "div",
      { class: `codebox ${wrap ? "wrap" : ""}` },
      h("div", { class: "codebox-head" }, h("span", { class: "file" }, icon("file", "sm"), filename), h("span", { class: "grow" }), copyBtn),
      h("div", { class: "codebox-body" }, wrap ? null : h("div", { class: "gutter" }, lineNumbers(code)), h("pre", { class: wrap ? "" : "" }, highlight(code, language))),
    );
  }

  /** Editable code: file tab, cursor position, Reset, line numbers, Tab to indent. */
  function codeEditor(initial, language, onSubmitKey) {
    const ext = fileExt(language);
    const area = h("textarea", { spellcheck: "false", autocapitalize: "off", autocomplete: "off", "aria-label": "Your answer" });
    area.value = initial;
    const gutter = h("div", { class: "gutter" }, lineNumbers(initial));
    const pos = h("span", {}, "Ln 1, Col 1");
    const sync = () => {
      gutter.textContent = lineNumbers(area.value);
      const before = area.value.slice(0, area.selectionStart).split("\n");
      pos.textContent = `Ln ${before.length}, Col ${before[before.length - 1].length + 1}`;
      gutter.scrollTop = area.scrollTop;
    };
    area.addEventListener("input", sync);
    area.addEventListener("keyup", sync);
    area.addEventListener("click", sync);
    area.addEventListener("scroll", () => (gutter.scrollTop = area.scrollTop));
    area.addEventListener("keydown", (e) => {
      if (e.key === "Tab" && !e.shiftKey) {
        e.preventDefault();
        area.setRangeText("  ", area.selectionStart, area.selectionEnd, "end");
        sync();
      } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onSubmitKey?.();
      }
    });
    const reset = h("button", { class: "btn small", type: "button", onclick: () => ((area.value = initial), sync(), area.focus()) }, icon("reset", "sm"), "Reset");
    const box = h(
      "div",
      { class: "codebox editor" },
      h("div", { class: "codebox-head" }, h("span", { class: "filetab" }, h("span", { class: "lang-short" }, ext.toUpperCase()), `solution.${ext}`), h("span", { class: "grow" }), pos, reset),
      h("div", { class: "codebox-body" }, gutter, area),
    );
    return { box, area };
  }

  // ───────── Data ─────────
  const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const fmtDateTime = (ms) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

  async function api(path, body) {
    const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    return res.json();
  }

  function replaceConcept(updated) {
    concepts = concepts.map((c) => (c.id === updated.id ? updated : c));
  }

  function setSync(ok) {
    $("#sync").classList.toggle("off", !ok);
    $("#sync .txt").textContent = ok ? "Synced with VS Code" : "VS Code not reachable";
  }

  async function load() {
    try {
      const data = await api("/api/concepts");
      concepts = data.concepts.sort((a, b) => b.createdAt - a.createdAt);
      stats = data.stats;
      if (data.theme) document.documentElement.dataset.theme = data.theme;
      if (!concepts.some((c) => c.id === selectedId)) selectedId = concepts[0]?.id ?? null;
      setSync(true);
      renderStats();
      renderList();
      renderDetail();
      route();
    } catch (error) {
      setSync(false);
      fill(
        $("#cards"),
        h("div", { class: "blank" }, h("h1", {}, "Can't reach LearnLoop"), h("p", { class: "error" }, String(error.message)), h("p", {}, "This page is served by the LearnLoop extension. Open VS Code with LearnLoop installed, then reload.")),
      );
      $("#cards").hidden = false;
    }
  }

  // ───────── Header ─────────
  function route() {
    const view = location.hash === "#concepts" || location.hash === "#notes" ? "concepts" : location.hash === "#skills" ? "skills" : "cards";
    document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("on", a.dataset.view === view));
    $("#cards").hidden = view !== "cards";
    $("#concepts").hidden = view !== "concepts";
    $("#skills").hidden = view !== "skills";
    if (view === "skills") renderSkills();
    updateBadge();
    // Redraw the cards home only when entering the view, so a session or its results stay put.
    if (view === "cards" && currentView !== "cards" && !session) renderCardsHome();
    currentView = view;
  }

  function renderStats() {
    if (!stats) return;
    fill(
      $("#stats"),
      h("span", {}, h("strong", {}, String(stats.total)), ` ${stats.total === 1 ? "concept" : "concepts"}`),
      h("span", { class: "sep" }, "·"),
      h("span", { class: "good" }, h("strong", {}, String(stats.mastered)), " mastered"),
      stats.streak ? [h("span", { class: "sep" }, "·"), h("span", {}, h("strong", {}, String(stats.streak)), "-day streak")] : null,
    );
    // Share of exercises done: the most visible sign of progress.
    const done = concepts.filter((c) => c.attempts.length).length;
    const pct = concepts.length ? Math.round((done / concepts.length) * 100) : 0;
    $("#meter").hidden = !concepts.length;
    $("#meter").title = `${done} of ${concepts.length} exercises done`;
    $("#meter .fill").style.width = `${pct}%`;
    $("#meter .pct").textContent = `${pct}%`;
  }

  const dueCards = () => concepts.filter((c) => c.due <= Date.now() && c.quiz.length).sort((a, b) => a.due - b.due);

  function updateBadge() {
    const due = dueCards().length;
    $("#due-badge").hidden = !due;
    $("#due-badge").textContent = String(due);
  }


  // ───────── Memory cards: home ─────────
  function whenDue(ms) {
    if (ms <= Date.now()) return "Due now";
    const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY);
    if (days <= 0) return "Later today";
    if (days === 1) return "Tomorrow";
    if (days < 30) return `In ${days} days`;
    return fmtDate(ms);
  }

  function intro() {
    return h(
      "div",
      { class: "intro" },
      h("span", { class: "pill" }, icon("code", "sm"), "Your LearnLoop memory cards"),
      h("h1", {}, "Remember the code your AI writes"),
      h(
        "p",
        { class: "lead" },
        "LearnLoop is a VS Code extension. When your AI assistant changes your code, it turns the concepts it used into memory cards: a question, the explanation, and an exercise with its correction.",
      ),
      h(
        "ol",
        { class: "steps" },
        h("li", {}, h("strong", {}, "Code with AI"), "Let Copilot, Claude or Cursor change your project in VS Code."),
        h("li", {}, h("strong", {}, "Get a lesson"), "Run ", h("code", {}, "LearnLoop: Learn from my latest changes"), "."),
        h("li", {}, h("strong", {}, "Review here"), "A few cards a day. Missed ones come back tomorrow, known ones later."),
      ),
    );
  }

  function renderCardsHome() {
    const due = dueCards();
    const deck = concepts.filter((c) => c.quiz.length).sort((a, b) => a.due - b.due);
    if (!deck.length) {
      fill($("#cards"), intro(), h("div", { class: "today" }, h("div", { class: "count zero" }, "0"), h("div", {}, h("h2", {}, "No cards yet"), h("p", {}, "Learn from your first change in VS Code and its cards appear here. No AI change yet? Run ", h("code", {}, "LearnLoop: Try a sample lesson"), "."))));
      return;
    }
    fill(
      $("#cards"),
      intro(),
      h(
        "div",
        { class: "today" },
        h("div", { class: `count ${due.length ? "" : "zero"}` }, due.length ? String(due.length) : icon("check", "lg")),
        h(
          "div",
          {},
          h("h2", {}, due.length ? `${plural(due.length, "card")} to review today` : "You're all caught up"),
          h("p", {}, due.length ? `About ${Math.max(1, Math.round(due.length * 0.5))} min. Answer with the mouse or keys 1–4.` : "Nothing is due. Practice doesn't change your schedule."),
        ),
        h(
          "div",
          { class: "row" },
          due.length ? h("button", { class: "btn primary", onclick: () => startSession(due, false) }, "Start review", icon("arrow", "sm")) : null,
          h("button", { class: `btn ${due.length ? "" : "primary"}`, onclick: () => startSession(shuffle(deck), true) }, "Practice all"),
        ),
      ),
      h(
        "div",
        { class: "deck" },
        h("h3", {}, `All cards · ${deck.length}`),
        h(
          "ul",
          {},
          deck.map((c) =>
            h(
              "li",
              {},
              h("span", { class: "name" }, c.name),
              h("span", { class: "tag lang sm" }, h("span", { class: "d" }), c.language),
              c.mastered ? h("span", { class: "tag good sm" }, "Mastered") : null,
              c.attempts.length ? h("span", { class: "tag good sm" }, icon("check", "sm"), "Exercise done") : null,
              h("span", { class: `when ${c.due <= Date.now() ? "now" : ""}` }, whenDue(c.due)),
            ),
          ),
        ),
      ),
    );
  }

  function shuffle(items) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ───────── Memory cards: session ─────────
  function startSession(queue, practice) {
    session = { queue, practice, index: 0, score: 0, missed: [], answered: false };
    drawCard();
    window.scrollTo({ top: 0 });
  }

  function drawCard() {
    const s = session;
    if (s.index >= s.queue.length) return finishSession();
    s.answered = false;
    const c = s.queue[s.index];
    // Daily review follows the extension's rotation; practice picks any question.
    const q = s.practice ? c.quiz[Math.floor(Math.random() * c.quiz.length)] : c.quiz[c.nextQuestion % c.quiz.length];

    const choiceEls = q.choices.map((choice, i) => h("button", { class: "choice", onclick: () => answer(i) }, h("span", { class: "k" }, String(i + 1)), h("span", {}, inline(choice))));
    const hintLine = h("div", { class: "hint-line" }, `Pick an answer, or press 1–${q.choices.length}`);
    const reveal = h("div", { class: "reveal", hidden: true });

    function answer(i) {
      if (s.answered) return;
      s.answered = true;
      const correct = i === q.answerIndex;
      if (correct) s.score++;
      else s.missed.push(c.name);
      choiceEls.forEach((el, j) => {
        el.disabled = true;
        el.classList.add(j === q.answerIndex ? "right" : j === i ? "wrong" : "dim");
      });
      hintLine.hidden = true;
      if (!s.practice) {
        api(`/api/concepts/${encodeURIComponent(c.id)}/review`, { correct })
          .then(({ concept }) => (replaceConcept(concept), updateBadge()))
          .catch((error) => console.error("LearnLoop: review not saved", error));
      }

      const nextBtn = h("button", { class: "btn primary", onclick: next }, s.index + 1 < s.queue.length ? "Next card" : "Finish", icon("arrow", "sm"));
      fill(
        reveal,
        h("span", { class: `verdict ${correct ? "good" : "bad"}` }, icon(correct ? "check" : "x", "sm"), correct ? "Correct" : "Not quite"),
        h("div", { class: "block" }, h("div", { class: "block-title" }, h("span", { class: "icon-box yellow" }, icon("bulb", "sm")), "Explanation"), prose(q.explanation)),
        c.notes.trim() ? h("div", { class: "block" }, h("div", { class: "block-title" }, h("span", { class: "icon-box purple" }, icon("edit", "sm")), "Your notes"), h("div", { class: "mynotes" }, c.notes)) : null,
        h(
          "div",
          { class: "block" },
          h("div", { class: "block-title" }, h("span", { class: "icon-box orange" }, icon("terminal", "sm")), "Exercise", c.attempts.length ? h("span", { class: "tag good sm" }, icon("check", "sm"), "Done") : null),
          h(
            "div",
            { class: "exercise-box" },
            h("div", { class: "task" }, prose(c.exercise.task)),
            h("details", {}, h("summary", {}, icon("chevron", "sm"), "Show the correction"), codeBox(c.exercise.solution, `correction.${fileExt(c.language)}`, c.language)),
          ),
        ),
        h(
          "div",
          { class: "row end" },
          h("span", { class: "kbd-hint" }, correct || s.practice ? [h("kbd", {}, "Enter"), " next card"] : "This card comes back tomorrow"),
          h("a", { class: "btn", href: `?c=${encodeURIComponent(c.id)}#concepts` }, "Do the exercise"),
          nextBtn,
        ),
      );
      reveal.hidden = false;
      setTimeout(() => nextBtn.focus({ preventScroll: true }), 50);
    }

    function next() {
      s.index++;
      drawCard();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    s.answer = answer;
    s.next = next;
    s.count = q.choices.length;
    fill(
      $("#cards"),
      h("div", { class: "session-head" }, h("span", {}, s.practice ? "Practice · your schedule doesn't change" : "Daily review"), h("span", {}, `${s.index + 1} of ${s.queue.length}`)),
      h("div", { class: "progress" }, h("div", { class: "bar", style: `width:${(s.index / s.queue.length) * 100}%` })),
      h(
        "article",
        { class: "flash" },
        h(
          "div",
          { class: "flash-body" },
          h("div", { class: "row" }, h("span", { class: "tag lang sm" }, h("span", { class: "d" }), c.language), h("span", { class: "eyebrow" }, c.name)),
          h("div", { class: "q" }, inline(q.question)),
          h("div", { class: "choices" }, choiceEls),
          hintLine,
        ),
        reveal,
      ),
    );
  }

  async function finishSession() {
    const s = session;
    session = null;
    if (!s.practice) {
      try {
        ({ stats } = await api("/api/review-day", {}));
        renderStats();
      } catch (error) {
        console.error("LearnLoop: streak not saved", error);
      }
    }
    const pct = Math.round((s.score / s.queue.length) * 100);
    fill(
      $("#cards"),
      h(
        "div",
        { class: "result" },
        h("div", { class: "eyebrow" }, s.practice ? "Practice done" : "Review done"),
        h("div", { class: "pct" }, `${pct}%`),
        h("h1", {}, `${s.score} of ${s.queue.length} correct`),
        h("p", {}, s.practice ? "Practice answers don't change your schedule." : stats?.streak ? `${stats.streak}-day streak. See you tomorrow.` : "See you tomorrow."),
        s.missed.length ? [h("div", { class: "label", style: "justify-content:center" }, "Worth another look"), h("div", { class: "missed" }, s.missed.map((n) => h("span", { class: "tag todo" }, n)))] : null,
        h("div", { class: "row center" }, h("button", { class: "btn primary", onclick: () => renderCardsHome() }, "Back to cards")),
      ),
    );
    updateBadge();
  }

  // ───────── Concepts & exercises ─────────
  function visible() {
    const q = query.trim().toLowerCase();
    return concepts.filter((c) => {
      if (filter === "notes" && !c.notes.trim()) return false;
      if (filter === "done" && !c.attempts.length) return false;
      if (filter === "todo" && c.attempts.length) return false;
      if (!q) return true;
      return [c.name, c.language, c.summary, c.notes].some((s) => (s || "").toLowerCase().includes(q));
    });
  }

  function renderList() {
    const items = visible();
    fill(
      $("#list"),
      items.length
        ? items.map((c) => {
            const on = c.id === selectedId;
            return h(
              "li",
              {},
              h(
                "button",
                { class: on ? "on" : "", onclick: () => select(c.id) },
                h("span", { class: "top-line" }, h("span", { class: "name" }, c.name), on && !c.attempts.length ? h("span", { class: "tag todo sm" }, "To do") : null),
                h(
                  "span",
                  { class: "tags" },
                  h("span", { class: "tag lang sm" }, h("span", { class: "d" }), c.language),
                  c.attempts.length ? h("span", { class: "tag good sm" }, icon("check", "sm"), "Exercise done") : null,
                  c.notes.trim() ? h("span", { class: "tag purple sm" }, "Notes") : null,
                ),
              ),
            );
          })
        : h("li", { class: "empty-list" }, concepts.length ? "Nothing matches." : "No concepts yet."),
    );
  }

  function select(id) {
    selectedId = id;
    history.replaceState(null, "", `?c=${encodeURIComponent(id)}#concepts`);
    renderList();
    renderDetail();
    window.scrollTo({ top: 0 });
  }

  const difficultyTag = (d) => h("span", { class: `tag ${d === "advanced" ? "purple" : d === "intermediate" ? "todo" : "blue"}` }, cap(d));

  /** "I already know this" and "Delete card", each confirmed by a second click. */
  function forgetButtons(c) {
    const make = (known) => {
      const label = known ? [icon("check", "sm"), "I already know this"] : [icon("trash", "sm"), "Delete card"];
      const btn = h("button", { class: `btn small ghost${known ? "" : " danger"}`, title: known ? "Remove this card, and never teach this concept again" : "Remove this card, for example if the lesson is wrong" }, ...label);
      let armed = false;
      let timer;
      btn.addEventListener("click", async () => {
        if (!armed) {
          armed = true;
          btn.classList.add("armed");
          fill(btn, known ? "Click again: remove as known" : "Click again to delete");
          timer = setTimeout(() => {
            armed = false;
            btn.classList.remove("armed");
            fill(btn, ...label);
          }, 4000);
          return;
        }
        clearTimeout(timer);
        btn.disabled = true;
        try {
          await api(`/api/concepts/${encodeURIComponent(c.id)}/forget`, { known });
          concepts = concepts.filter((x) => x.id !== c.id);
          selectedId = concepts[0]?.id ?? null;
          await load();
        } catch (error) {
          btn.disabled = false;
          fill(btn, `Failed: ${error.message}`);
        }
      });
      return btn;
    };
    return h("div", { class: "forget" }, make(true), make(false));
  }

  function renderDetail() {
    const c = concepts.find((x) => x.id === selectedId);
    if (!c) {
      fill($("#detail"), h("div", { class: "blank" }, h("h1", {}, "No concepts yet"), h("p", {}, "In VS Code, run “LearnLoop: Learn from my latest changes”, or “LearnLoop: Try a sample lesson” to see how it works. Each concept shows up here with its exercise, explanation and your notes.")));
      return;
    }
    const openBtn = h("button", { class: "btn vscode", title: "Opens this exercise in a new tab of your VS Code window" }, icon("code"), "Open in editor", icon("external", "sm"));
    const openNote = h("div", { class: "open-note", hidden: true });
    openBtn.addEventListener("click", async () => {
      openBtn.disabled = true;
      try {
        await api(`/api/concepts/${encodeURIComponent(c.id)}/open`, {});
        fill(openBtn, icon("check", "sm"), "Opened in VS Code");
        // The browser keeps focus, so say where the exercise went.
        fill(openNote, "Switch to your VS Code window: the exercise is in a new tab. When it works, run ", h("code", {}, "LearnLoop: Save exercise as done"), ".");
        openNote.className = "open-note";
      } catch (error) {
        fill(openNote, `Couldn't open it in VS Code (${error.message}). Is VS Code still open with LearnLoop?`);
        openNote.className = "open-note err";
      }
      openNote.hidden = false;
      setTimeout(() => {
        openBtn.disabled = false;
        fill(openBtn, icon("code"), "Open in editor", icon("external", "sm"));
      }, 4000);
    });
    fill(
      $("#detail"),
      h(
        "div",
        { class: "meta-line" },
        h("span", { class: "tag lang" }, h("span", { class: "d" }), c.language),
        difficultyTag(c.difficulty),
        h("span", { class: "sep" }, "•"),
        h("span", { class: "date" }, icon("calendar", "sm"), "learned ", h("strong", {}, fmtDate(c.createdAt))),
      ),
      h("div", { class: "title-row" }, h("h1", {}, c.name), h("div", { class: "title-actions" }, openBtn, forgetButtons(c))),
      openNote,
      h("p", { class: "lead" }, inline(c.summary)),
      exercisePanel(c),
      lessonPanel(c),
      notesPanel(c),
    );
  }

  function panel(iconName, color, title, aside, ...body) {
    return h(
      "section",
      { class: "panel" },
      h("div", { class: "panel-head" }, h("span", { class: `icon-box ${color}` }, icon(iconName)), h("h2", {}, title), aside ? h("div", { class: "aside" }, aside) : null),
      h("div", { class: "panel-body" }, body),
    );
  }

  function exercisePanel(c) {
    const ex = c.exercise;
    const last = c.attempts[c.attempts.length - 1];
    const older = c.attempts.slice(0, -1).reverse();
    const ext = fileExt(c.language);

    const submitBtn = h("button", { class: "btn primary big" }, icon("check"), last ? "Save new answer" : "Done, show the correction");
    const { box, area } = codeEditor(ex.starterCode, c.language, () => submitBtn.click());
    submitBtn.addEventListener("click", async () => {
      submitBtn.disabled = true;
      try {
        const { concept } = await api(`/api/concepts/${encodeURIComponent(c.id)}/attempts`, { code: area.value });
        replaceConcept(concept);
        renderStats();
        renderList();
        renderDetail();
      } catch (error) {
        submitBtn.disabled = false;
        submitBtn.lastChild.textContent = `Not saved: ${error.message}`;
      }
    });

    const checkLabel = [icon("zap"), "Check my answer"];
    const checkBtn = h("button", { class: "btn big", title: "AI feedback on your answer, without giving away the solution" }, checkLabel);
    const feedback = h("div", { class: "check-box", hidden: true, "aria-live": "polite" });
    checkBtn.addEventListener("click", async () => {
      if (!area.value.trim() || area.value.trim() === ex.starterCode.trim()) {
        showCheck(feedback, { verdict: "info", feedback: "Write your answer in the editor first, then check it." });
        return;
      }
      checkBtn.disabled = true;
      fill(checkBtn, h("span", { class: "spinner" }), "Checking…");
      try {
        const { check, concept } = await api(`/api/concepts/${encodeURIComponent(c.id)}/check`, { code: area.value });
        if (concept) {
          // Correct: saved as done, so show the answer next to the correction.
          replaceConcept(concept);
          renderStats();
          renderList();
          renderDetail();
          return;
        }
        showCheck(feedback, check);
      } catch (error) {
        showCheck(feedback, { verdict: "error", feedback: `Couldn't check it: ${error.message}` });
      }
      checkBtn.disabled = false;
      fill(checkBtn, checkLabel);
    });

    const correctionOnly = h("details", {}, h("summary", {}, icon("chevron", "sm"), "Show the correction without answering"), codeBox(ex.solution, `correction.${ext}`, c.language));
    const editor = [
      h("div", { class: "label" }, "Your answer", h("span", { class: "aside" }, "Tab to indent · ⌘↵ to submit")),
      box,
      feedback,
      h("div", { class: "actions" }, checkBtn, submitBtn, last ? null : correctionOnly),
      h(
        "div",
        { class: "or-line" },
        icon("zap", "sm"),
        "Or click ",
        h("strong", {}, "“Open in editor”"),
        " to write it in VS Code, then click ",
        h("strong", {}, "✅ Check my answer"),
        " above your code.",
      ),
    ];

    return panel(
      "terminal",
      "orange",
      "Exercise",
      last ? h("span", { class: "tag good" }, icon("check", "sm"), c.attempts.length > 1 ? `Done ${c.attempts.length}×` : "Done") : h("span", { class: "tag todo" }, h("span", { class: "d" }), "To do"),
      h("div", { class: "task" }, prose(ex.task)),
      last
        ? [
            last.check ? checkView(last.check) : null,
            h(
              "div",
              { class: "compare" },
              h("div", {}, h("div", { class: "label" }, "Your answer"), codeBox(last.code || "", `solution.${ext}`, c.language, { wrap: true }), h("div", { class: "attempt-meta" }, fmtDateTime(last.doneAt), last.check ? " · checked by AI" : "")),
              h("div", {}, h("div", { class: "label good" }, "Correction"), codeBox(ex.solution, `correction.${ext}`, c.language, { wrap: true })),
            ),
            older.length
              ? h(
                  "details",
                  {},
                  h("summary", {}, icon("chevron", "sm"), `Earlier answers (${older.length})`),
                  older.map((a) => [h("div", { class: "attempt-meta" }, fmtDateTime(a.doneAt)), codeBox(a.code || "", `solution.${ext}`, c.language, { wrap: true })]),
                )
              : null,
            h("details", {}, h("summary", {}, icon("chevron", "sm"), "Try it again"), editor),
          ]
        : [h("details", {}, h("summary", {}, icon("chevron", "sm"), "Hint"), h("div", { class: "hint-text" }, prose(ex.hint))), editor],
    );
  }

  const VERDICT = {
    correct: ["good", "check", "Correct!"],
    almost: ["almost", "bulb", "Almost there."],
    incorrect: ["bad", "x", "Not yet."],
    info: ["info", "bulb", ""],
    error: ["bad", "x", ""],
  };
  function checkView(check) {
    const [cls, ic, title] = VERDICT[check.verdict] || VERDICT.info;
    return h(
      "div",
      { class: `check-box ${cls}` },
      h("div", { class: "check-title" }, icon(ic, "sm"), title ? h("strong", {}, title) : null, h("span", {}, inline(check.feedback))),
      check.hint ? h("details", {}, h("summary", {}, icon("chevron", "sm"), "Show a hint"), h("div", { class: "hint-text" }, inline(check.hint))) : null,
    );
  }
  function showCheck(box, check) {
    const view = checkView(check);
    box.className = view.className;
    box.replaceChildren(...view.childNodes);
    box.hidden = false;
  }

  function lessonPanel(c) {
    return panel(
      "bulb",
      "yellow",
      "Explanation",
      null,
      h("div", { class: "why" }, h("p", {}, h("strong", {}, "Why it matters. "), inline(c.whyItMatters)), prose(c.explanation)),
      explainedView(c),
      c.codeExcerpt
        ? [
            h("div", { class: "from" }, "From your code", c.file ? [h("span", { class: "sep" }, "•"), h("span", { class: "file" }, c.file)] : null),
            codeBox(c.codeExcerpt, c.file || `excerpt.${fileExt(c.language)}`, c.language),
          ]
        : null,
      docsLinks(c.docs),
    );
  }

  function docsLinks(docs) {
    const safe = (docs || []).filter((d) => /^https:\/\//.test(d.url || ""));
    if (!safe.length) return null;
    return h(
      "div",
      { class: "docs" },
      h("span", { class: "docs-label" }, icon("book", "sm"), "Go deeper"),
      safe.map((d) => h("a", { href: d.url, target: "_blank", rel: "noopener noreferrer", title: d.url }, d.title, icon("external", "sm"))),
    );
  }

  /** The developer's last "Explain it back" answer, with its grade. */
  function explainedView(c) {
    const last = (c.explained || [])[c.explained.length - 1];
    if (!last) return null;
    const [cls, ic, title] = { solid: ["good", "check", "Solid"], partial: ["almost", "bulb", "On the right track"], off: ["bad", "x", "Not quite"] }[last.verdict] || ["info", "bulb", ""];
    return h(
      "div",
      { class: `check-box ${cls}` },
      h("div", { class: "check-title" }, icon(ic, "sm"), h("strong", {}, `Your explanation · ${title}`)),
      h("p", { class: "explained-text" }, `“${last.text}”`),
      h("div", { class: "muted-line" }, inline(last.feedback)),
    );
  }

  // ───────── Skills map (made to be screenshotted and shared) ─────────
  function renderSkills() {
    if (!concepts.length) {
      fill($("#skills"), h("div", { class: "blank" }, h("h1", {}, "Your skills map is empty"), h("p", {}, "Learn your first concept in VS Code (or run “LearnLoop: Try a sample lesson”) and it shows up here.")));
      return;
    }
    const byLang = new Map();
    for (const c of concepts) {
      const key = (c.language || "Other").trim();
      const g = byLang.get(key) || { name: key, total: 0, mastered: 0 };
      g.total++;
      if (c.mastered) g.mastered++;
      byLang.set(key, g);
    }
    const groups = [...byLang.values()].sort((a, b) => b.total - a.total);
    const max = groups[0].total;
    const mastered = concepts.filter((c) => c.mastered).length;
    const exercises = concepts.filter((c) => c.attempts.length).length;
    const explained = concepts.filter((c) => (c.explained || []).length).length;
    const since = Math.min(...concepts.map((c) => c.createdAt));

    const card = h(
      "div",
      { class: "skills-card" },
      h(
        "div",
        { class: "skills-head" },
        h("span", { class: "logo" }, icon("logo")),
        h("div", {}, h("div", { class: "skills-brand" }, "LearnLoop"), h("div", { class: "skills-sub" }, `Skills map · since ${fmtDate(since)}`)),
      ),
      h(
        "div",
        { class: "skills-hero" },
        h("div", { class: "big" }, String(concepts.length)),
        h("div", {}, h("strong", {}, concepts.length === 1 ? "concept learned" : "concepts learned"), h("span", {}, "from the code my AI wrote")),
      ),
      h(
        "div",
        { class: "skills-stats" },
        statBox(mastered, "mastered", "good"),
        statBox(exercises, exercises === 1 ? "exercise done" : "exercises done", "orange"),
        statBox(explained, "explained back", "purple"),
        statBox(stats?.streak ?? 0, "day streak", "yellow"),
      ),
      h(
        "div",
        { class: "skills-bars" },
        groups.slice(0, 8).map((g) =>
          h(
            "div",
            { class: "bar-row" },
            h("span", { class: "bar-name" }, g.name),
            h(
              "span",
              { class: "bar-track" },
              h("span", { class: "bar-fill", style: `width:${(g.total / max) * 100}%` }, h("span", { class: "bar-mastered", style: `width:${(g.mastered / g.total) * 100}%` })),
            ),
            h("span", { class: "bar-count" }, String(g.total)),
          ),
        ),
      ),
      h(
        "div",
        { class: "skills-cloud" },
        concepts
          .slice()
          .sort((a, b) => Number(b.mastered) - Number(a.mastered) || a.name.localeCompare(b.name))
          .slice(0, 40)
          .map((c) => h("span", { class: `tag ${c.mastered ? "good" : ""}` }, c.mastered ? icon("check", "sm") : null, c.name)),
      ),
      h("div", { class: "skills-foot" }, h("span", {}, h("span", { class: "legend m" }), "mastered"), h("span", {}, h("span", { class: "legend l" }), "learning"), h("span", { class: "made" }, "learnloop · VS Code extension")),
    );

    const copyBtn = h("button", { class: "btn" }, icon("share", "sm"), "Copy as text");
    copyBtn.addEventListener("click", () => {
      const text =
        `I've learned ${concepts.length} programming concepts from the code my AI wrote (${mastered} mastered) with LearnLoop:\n` +
        groups.map((g) => `• ${g.name}: ${g.total}`).join("\n");
      copyText(text, copyBtn);
    });
    fill(
      $("#skills"),
      h("div", { class: "skills-intro" }, h("h1", {}, "Your skills map"), h("p", {}, "Everything you learned from your AI's code. Take a screenshot of the card to share it.")),
      card,
      h(
        "div",
        { class: "row center skills-actions" },
        copyBtn,
        h("a", { class: "btn", href: "/api/export/anki", download: "learnloop-anki.txt", title: "A file Anki imports with File → Import" }, icon("download", "sm"), "Export to Anki"),
      ),
    );
  }

  function statBox(value, label, color) {
    return h("div", { class: `stat-box ${color}` }, h("strong", {}, String(value)), h("span", {}, label));
  }

  function notesPanel(c) {
    const count = h("span", {}, `${c.notes.length} chars`);
    const state = h("span", {}, c.notes ? "Saved" : "Not saved yet");
    const area = h("textarea", { class: "notes", placeholder: "What you understood, gotchas, how you'd explain it to someone else…", "aria-label": "Your notes" });
    area.value = c.notes;
    let timer;
    const save = async () => {
      clearTimeout(timer);
      try {
        const { concept } = await api(`/api/concepts/${encodeURIComponent(c.id)}/notes`, { notes: area.value });
        replaceConcept(concept);
        state.textContent = "Saved";
        state.className = "saved-ok";
        renderList();
      } catch (error) {
        state.textContent = `Not saved: ${error.message}`;
        state.className = "saved-err";
      }
    };
    area.addEventListener("input", () => {
      count.textContent = `${area.value.length} chars`;
      state.textContent = "Saving…";
      state.className = "";
      clearTimeout(timer);
      timer = setTimeout(save, 600);
    });
    area.addEventListener("blur", () => {
      if (state.textContent === "Saving…") save();
    });
    return panel("edit", "purple", "My notes", [count, h("span", {}, "·"), state], area);
  }

  // ───────── Keyboard & controls ─────────
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest?.("textarea, input");
    if (e.key === "/" && !typing && !$("#concepts").hidden) {
      e.preventDefault();
      $("#search").focus();
      return;
    }
    if (!session || $("#cards").hidden || typing) return;
    const n = Number(e.key);
    if (!session.answered && n >= 1 && n <= session.count) session.answer(n - 1);
    else if (session.answered && e.key === "Enter" && !["BUTTON", "A"].includes(document.activeElement?.tagName)) session.next();
  });
  window.addEventListener("hashchange", route);
  $("#search").addEventListener("input", (e) => {
    query = e.target.value;
    renderList();
  });
  document.querySelectorAll(".filters button").forEach((b) =>
    b.addEventListener("click", () => {
      filter = b.dataset.filter;
      document.querySelectorAll(".filters button").forEach((x) => x.classList.toggle("on", x === b));
      renderList();
    }),
  );
  // Pick up lessons and exercises saved in VS Code while this tab was in the background.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !session && !document.activeElement?.closest?.("textarea, input")) load();
  });

  load();
})();
