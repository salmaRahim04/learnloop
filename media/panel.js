// @ts-check
(function () {
  // @ts-ignore acquireVsCodeApi is injected by VS Code
  const vscode = acquireVsCodeApi();
  const app = /** @type {HTMLElement} */ (document.getElementById("app"));
  const post = (msg) => vscode.postMessage(msg);

  // ───────────────────────── DOM helpers ─────────────────────────

  /** h("div", {class: "x", onclick}, child, "text") */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "onclick") el.addEventListener("click", v);
      else if (k === "style") el.style.cssText = v; // CSSOM: allowed by the CSP
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const c of children.flat(3)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  /** SVG elements need their own namespace. */
  function s(tag, attrs, ...children) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
    children.forEach((c) => el.append(c));
    return el;
  }

  // Lucide-style line icons (same set as the companion web page).
  const ICONS = {
    logo: ["path:m15 10 5 5-5 5", "path:M4 4v7a4 4 0 0 0 4 4h12"],
    check: ["path:M20 6 9 17l-5-5"],
    x: ["path:M18 6 6 18", "path:m6 6 12 12"],
    trash: ["path:M3 6h18", "path:M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "path:M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
    arrow: ["path:M5 12h14", "path:m12 5 7 7-7 7"],
    bulb: ["path:M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5", "path:M9 18h6", "path:M10 22h4"],
    terminal: ["rect:3,3,18,18,2", "path:m7 11 2-2-2-2", "path:M11 13h4"],
    code: ["path:m16 18 6-6-6-6", "path:m8 6-6 6 6 6"],
    eye: ["path:M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0", "circle:12,12,3"],
    zap: ["path:M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"],
    cap: ["path:M21.42 10.92a1 1 0 0 0-.02-1.84L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.83l8.57 3.91a2 2 0 0 0 1.66 0z", "path:M22 10v6", "path:M6 12.5V16a6 3 0 0 0 12 0v-3.5"],
    sparkles: ["path:M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z"],
    flame: ["path:M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"],
    award: ["circle:12,8,6", "path:M15.48 12.89 17 22l-5-3-5 3 1.52-9.11"],
    clock: ["circle:12,12,10", "path:M12 6v6l4 2"],
    layers: ["path:M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z", "path:m2 12 8.58 3.91a2 2 0 0 0 1.66 0L21 12", "path:m2 17 8.58 3.91a2 2 0 0 0 1.66 0L21 17"],
    book: ["path:M12 7v14", "path:M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"],
    notebook: ["rect:4,2,16,20,2", "path:M2 6h4", "path:M2 10h4", "path:M2 14h4", "path:M2 18h4", "path:M16 2v20"],
    file: ["path:M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "path:M14 2v4a2 2 0 0 0 2 2h4"],
    copy: ["rect:8,8,14,14,2", "path:M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"],
    compass: ["circle:12,12,10", "path:m16.24 7.76-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12z"],
    reset: ["path:M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "path:M3 3v5h5"],
  };
  function icon(name, cls) {
    const svg = s("svg", { viewBox: "0 0 24 24", class: `ic ${cls || ""}`.trim(), "aria-hidden": "true" });
    for (const spec of ICONS[name] || []) {
      const [kind, data] = spec.split(":");
      const v = data.split(",");
      if (kind === "path") svg.append(s("path", { d: data }));
      else if (kind === "circle") svg.append(s("circle", { cx: v[0], cy: v[1], r: v[2] }));
      else svg.append(s("rect", { x: v[0], y: v[1], width: v[2], height: v[3], rx: v[4] }));
    }
    return svg;
  }
  ICONS.edit = ["path:M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7", "path:M18.4 2.6a1 1 0 0 1 3 3l-9 9a2 2 0 0 1-.85.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.85z"];
  ICONS.external = ["path:M15 3h6v6", "path:M10 14 21 3", "path:M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"];

  /** "Go deeper" links to official docs (https only, checked again here). */
  function docsList(docs) {
    const safe = (docs || []).filter((d) => /^https:\/\//.test(d.url || ""));
    if (!safe.length) return null;
    return h("div", { class: "docs" },
      h("span", { class: "docs-label" }, icon("book", "sm"), "Go deeper"),
      safe.map((d) => h("a", { href: d.url, title: d.url }, d.title, icon("external", "sm"))),
    );
  }

  /** Pending "Explain it back" grades, by concept id. */
  const explainCallbacks = new Map();

  /** Small coloured square holding an icon (panel headers, tiles). */
  const iconBox = (name, color) => h("span", { class: `icon-box ${color || ""}` }, icon(name));

  /** Inline `code` and **bold**. */
  function inline(text) {
    return String(text || "")
      .split(/(`[^`]+`|\*\*[^*]+\*\*)/)
      .map((part) => {
        if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return h("code", {}, part.slice(1, -1));
        if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return h("strong", {}, part.slice(2, -2));
        return part;
      });
  }

  /** Paragraphs split on blank lines; lines starting with "- " become a list. */
  function prose(text) {
    return String(text || "")
      .split(/\n\s*\n/)
      .filter((p) => p.trim())
      .map((p) => {
        const lines = p.split("\n");
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
          return h("ul", {}, lines.map((l) => h("li", {}, inline(l.replace(/^\s*[-*•]\s+/, "")))));
        }
        return h("p", {}, inline(p));
      });
  }

  // ───────────────────────── syntax highlighting ─────────────────────────

  const KEYWORDS = new Set(
    (
      "const let var function return if else for while do switch case break continue new class extends super this " +
      "import export from default async await try catch finally throw typeof instanceof in of void delete yield " +
      "def lambda pass with as elif except raise global nonlocal is not and or None True False self " +
      "public private protected static final interface implements package enum struct fn impl pub mut match use " +
      "func go defer chan select type null undefined true false SELECT FROM WHERE JOIN LEFT RIGHT INNER ON GROUP BY ORDER INSERT UPDATE DELETE INTO VALUES AS"
    ).split(" "),
  );
  const TOKEN =
    /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|--[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/g;

  function highlight(code) {
    const out = [];
    let last = 0;
    for (const m of code.matchAll(TOKEN)) {
      if (m.index > last) out.push(code.slice(last, m.index));
      const [text, comment, str, num, call, word] = m;
      if (comment) out.push(h("span", { class: "tk-c" }, text));
      else if (str) out.push(h("span", { class: "tk-s" }, text));
      else if (num) out.push(h("span", { class: "tk-n" }, text));
      else if (call) out.push(h("span", { class: KEYWORDS.has(call) ? "tk-k" : "tk-f" }, text));
      else if (word && KEYWORDS.has(word)) out.push(h("span", { class: "tk-k" }, text));
      else out.push(text);
      last = m.index + text.length;
    }
    out.push(code.slice(last));
    return out;
  }

  /** Editor-style code window with file name and copy button. */
  function codeWindow(code, title) {
    if (!code || !code.trim()) return null;
    const copy = h(
      "button",
      {
        class: "ghost small",
        onclick: () => {
          post({ type: "copy", text: code });
          copy.replaceChildren(icon("check", "sm"), "Copied");
          setTimeout(() => copy.replaceChildren(icon("copy", "sm"), "Copy"), 1400);
        },
      },
      icon("copy", "sm"),
      "Copy",
    );
    return h(
      "div",
      { class: "codewin" },
      h("div", { class: "codewin-bar" }, icon("file", "sm"), h("span", { class: "codewin-title" }, title || "snippet"), copy),
      h("pre", {}, h("code", {}, highlight(code.replace(/\s+$/, "")))),
    );
  }

  // ───────────────────────── small components ─────────────────────────

  function chip(text, kind) {
    return h("span", { class: `chip ${kind || ""}` }, text);
  }

  function difficultyChip(d) {
    const label = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" }[d] || d;
    return chip(label, `diff-${d}`);
  }

  function button(label, onclick, kind, extra) {
    return h("button", { class: kind || "secondary", onclick, ...(extra || {}) }, label);
  }

  function ring(fraction, label, sub) {
    const r = 52;
    const c = 2 * Math.PI * r;
    const fg = s("circle", { cx: 60, cy: 60, r, class: "ring-fg", "stroke-dasharray": c, "stroke-dashoffset": c });
    const svg = s(
      "svg",
      { viewBox: "0 0 120 120", class: "ring" },
      s("defs", {}, s("linearGradient", { id: "rg", x1: 0, y1: 0, x2: 1, y2: 1 }, s("stop", { offset: "0%", "stop-color": "var(--accent)" }), s("stop", { offset: "100%", "stop-color": "var(--accent-2)" }))),
      s("circle", { cx: 60, cy: 60, r, class: "ring-bg" }),
      fg,
    );
    requestAnimationFrame(() => requestAnimationFrame(() => fg.setAttribute("stroke-dashoffset", String(c * (1 - fraction)))));
    return h("div", { class: "ring-wrap" }, svg, h("div", { class: "ring-label" }, h("strong", {}, label), h("span", {}, sub)));
  }

  function confetti(host) {
    const colors = ["var(--accent)", "var(--accent-2)", "var(--good)", "#fbbf24", "#fb923c"];
    const layer = h("div", { class: "confetti", "aria-hidden": "true" });
    for (let i = 0; i < 28; i++) {
      layer.append(
        h("i", {
          style: `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.25}s;--dx:${(Math.random() - 0.5) * 160}px;--rot:${Math.random() * 720}deg`,
        }),
      );
    }
    host.append(layer);
    setTimeout(() => layer.remove(), 1800);
  }

  function relativeDay(ms) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (ms <= Date.now()) return "due today";
    const due = new Date(ms);
    due.setHours(0, 0, 0, 0);
    const days = Math.round((due.getTime() - today.getTime()) / 86400000);
    if (days <= 0) return "due today";
    if (days === 1) return "tomorrow";
    if (days < 7) return `in ${days} days`;
    if (days < 30) return `in ${Math.round(days / 7)} wk`;
    return `in ${Math.round(days / 30)} mo`;
  }

  // ───────────────────────── quiz question ─────────────────────────

  /**
   * One multiple-choice question. Keys 1–4 / A–D answer it.
   * onAnswer(correct) runs once.
   */
  function questionView(q, onAnswer) {
    const feedback = h("div", { class: "feedback", "aria-live": "polite" });
    let answered = false;
    const card = h("div", { class: "question" });
    const choose = (i) => {
      if (answered) return;
      answered = true;
      const correct = i === q.answerIndex;
      buttons.forEach((b, j) => {
        b.disabled = true;
        if (j === q.answerIndex) b.classList.add("right");
        else if (j === i) b.classList.add("wrong");
        else b.classList.add("dim");
      });
      feedback.className = `feedback show ${correct ? "good" : "bad"}`;
      feedback.replaceChildren(
        h("div", { class: "feedback-title" }, correct ? [icon("check", "sm"), "Correct!"] : [icon("x", "sm"), "Not quite. Here's why:"]),
        ...prose(q.explanation),
      );
      if (correct) confetti(card);
      else card.classList.add("shake");
      onAnswer && onAnswer(correct);
    };
    const buttons = q.choices.map((choice, i) =>
      h("button", { class: "choice", onclick: () => choose(i) }, h("span", { class: "letter" }, String.fromCharCode(65 + i)), h("span", { class: "choice-text" }, inline(choice))),
    );
    card.append(h("div", { class: "q" }, prose(q.question)), h("div", { class: "choices" }, buttons), feedback);
    pendingKeyHandler = (e) => {
      const k = e.key.toLowerCase();
      const idx = "1234".indexOf(k) !== -1 ? "1234".indexOf(k) : "abcd".indexOf(k);
      if (idx >= 0 && idx < buttons.length) choose(idx);
    };
    return card;
  }

  // A question registers its keys as "pending"; screen() activates them once that question is on screen.
  let keyHandler = /** @type {null | ((e: KeyboardEvent) => void)} */ (null);
  let pendingKeyHandler = /** @type {null | ((e: KeyboardEvent) => void)} */ (null);
  document.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.key === "Enter") {
      const next = document.querySelector("[data-next]:not([disabled])");
      if (next instanceof HTMLElement && next.offsetParent !== null) {
        e.preventDefault();
        next.click();
        return;
      }
    }
    keyHandler && keyHandler(e);
  });

  // ───────────────────────── views ─────────────────────────

  /** "I already know this" and "Delete card". VS Code asks to confirm both. */
  function cardActions(c) {
    return h(
      "div",
      { class: "card-actions" },
      button([icon("check", "sm"), "I already know this"], () => post({ type: "forget", id: c.id, known: true }), "ghost small", {
        title: "Remove this card, and never teach this concept again",
      }),
      button([icon("trash", "sm"), "Delete card"], () => post({ type: "forget", id: c.id, known: false }), "ghost small danger", {
        title: "Remove this card, for example if the lesson is wrong",
      }),
    );
  }

  const LEVELS = [
    ["beginner", "Beginner", "new to coding"],
    ["junior", "Junior", "I know the basics"],
    ["intermediate", "Intermediate", "skip common ones"],
    ["advanced", "Advanced", "senior-level only"],
  ];

  /** Your level: which concepts are too basic to teach you. Saved in the learnloop.level setting. */
  function levelPicker(level) {
    const select = h(
      "select",
      { class: "level-select", "aria-label": "Your level", title: "Lessons skip the concepts that are too basic for your level" },
      LEVELS.map(([value, label, hint]) => h("option", { value }, `${label} · ${hint}`)),
    );
    select.value = level || "junior";
    select.addEventListener("change", () => post({ type: "setLevel", level: select.value }));
    return h("label", { class: "level" }, h("span", {}, "Your level"), select);
  }

  function topbar(right) {
    return h(
      "div",
      { class: "topbar" },
      h("button", { class: "brand", onclick: () => post({ type: "home" }), title: "Dashboard" }, h("span", { class: "logo" }, icon("logo")), h("span", {}, "LearnLoop")),
      h("div", { class: "topbar-right" }, right),
    );
  }

  function screen(...children) {
    keyHandler = pendingKeyHandler;
    pendingKeyHandler = null;
    const el = h("div", { class: "screen" }, ...children);
    app.replaceChildren(el);
    window.scrollTo(0, 0);
    return el;
  }

  // Loading
  function renderLoading(state) {
    const tips = [
      "Tip: you remember more when you explain a concept out loud.",
      "Tip: write the exercise yourself before you look at the solution.",
      "Tip: getting a quiz question wrong is useful: that concept comes back sooner.",
      "Tip: five minutes of review a day beats an hour once a week.",
    ];
    screen(
      topbar(),
      h(
        "div",
        { class: "loading" },
        h("div", { class: "orb" }, h("span"), h("span"), h("span")),
        h("h2", {}, "Preparing your lesson"),
        h("p", { class: "muted" }, state.message),
        h("p", { class: "tip" }, tips[Math.floor(Math.random() * tips.length)]),
        h("div", { class: "skeleton" }, h("i", { style: "width:70%" }), h("i", { style: "width:92%" }), h("i", { style: "width:84%" }), h("i", { style: "width:55%" })),
      ),
    );
  }

  // Error / empty
  function renderError(state) {
    screen(
      topbar(),
      h(
        "div",
        { class: "empty" },
        h("div", { class: "empty-art" }, iconBox("compass", "orange")),
        h("h2", {}, state.title || "Heads up"),
        h("div", { class: "muted" }, prose(state.message)),
        h("div", { class: "row center" }, button("Try again", () => post({ type: "learnChanges" }), "primary"), button("Go to dashboard", () => post({ type: "home" }))),
      ),
    );
  }

  // Dashboard
  function renderHome(state) {
    const st = state.stats;
    const tile = (value, label, ic, color) => h("div", { class: "tile" }, iconBox(ic, color), h("div", {}, h("div", { class: "tile-value" }, String(value)), h("div", { class: "tile-label" }, label)));

    const hero =
      st.total === 0
        ? h(
            "section",
            { class: "hero" },
            h("span", { class: "pill vs" }, icon("code", "sm"), "VS Code extension"),
            h("h1", {}, "Learn the code ", h("span", { class: "accent" }, "your AI writes.")),
            h("p", { class: "lead" }, "Let your AI assistant write some code, then turn it into a short lesson, a quiz and an exercise. LearnLoop brings each concept back right before you'd forget it."),
            h(
              "div",
              { class: "row" },
              button([icon("cap"), "Try a sample lesson"], () => post({ type: "trySample" }), "primary big", { "data-next": true }),
              button([icon("sparkles"), "Learn from my latest changes"], () => post({ type: "learnChanges" }), "secondary big"),
            ),
            h("p", { class: "muted small" }, "The sample needs no setup and no AI: it shows the whole loop in 2 minutes."),
            h(
              "ol",
              { class: "how" },
              h("li", {}, h("strong", {}, "Code"), h("span", {}, "Let Copilot, Claude or Cursor change your project.")),
              h("li", {}, h("strong", {}, "Learn"), h("span", {}, "Get a lesson on the concepts it used, explained with your own code.")),
              h("li", {}, h("strong", {}, "Remember"), h("span", {}, "A 2-minute daily quiz keeps every concept fresh.")),
            ),
          )
        : h(
            "section",
            { class: "hero" },
            h("div", { class: "eyebrow" }, greeting()),
            h("h1", {}, st.dueToday ? ["You have ", h("span", { class: "accent" }, `${st.dueToday} concept${st.dueToday > 1 ? "s" : ""}`), " to review"] : ["You're ", h("span", { class: "accent" }, "all caught up.")]),
            h("p", { class: "lead" }, st.dueToday ? `About ${Math.max(1, Math.round(st.dueToday * 0.5))} minute${st.dueToday > 2 ? "s" : ""}. Keep your streak going!` : "Come back tomorrow, or learn something new from your latest changes."),
            h(
              "div",
              { class: "row" },
              st.dueToday ? button(["Start review", icon("arrow")], () => post({ type: "startReview" }), "primary big", { "data-next": true }) : null,
              button([icon("sparkles"), "Learn from latest changes"], () => post({ type: "learnChanges" }), st.dueToday ? "secondary big" : "primary big"),
              st.total > 0 ? button("Practice all", () => post({ type: "startReview", all: true }), "ghost big") : null,
              st.total > 0 ? button([icon("notebook"), "Notes & exercises"], () => post({ type: "openNotesApp" }), "ghost big") : null,
            ),
          );

    screen(
      topbar([levelPicker(state.level), st.streak ? chip([icon("flame", "sm"), `${st.streak}-day streak`], "streak") : null]),
      state.notice ? h("div", { class: "notice" }, state.notice) : null,
      hero,
      st.total
        ? h(
            "section",
            { class: "tiles" },
            tile(st.dueToday, "Due today", "clock", "orange"),
            tile(st.total, "Concepts", "layers", "blue"),
            tile(st.mastered, "Mastered", "award", "green"),
            tile(st.streak, "Day streak", "flame", "yellow"),
          )
        : null,
      st.total
        ? h(
            "section",
            { class: "panel" },
            h("div", { class: "panel-head" }, h("h3", {}, "Your concepts"), h("span", { class: "muted small" }, `${st.mastered} mastered · ${st.learning} learning`)),
            h("div", { class: "mastery" }, h("div", { class: "mastery-bar", style: `width:${st.total ? (st.mastered / st.total) * 100 : 0}%` })),
            h(
              "ul",
              { class: "concept-list" },
              state.recent.map((c) =>
                h(
                  "li",
                  {},
                  h("span", { class: `dot ${c.mastered ? "m" : c.due <= Date.now() ? "d" : ""}` }),
                  h("span", { class: "cl-name" }, c.name),
                  h("span", { class: "cl-lang" }, c.language),
                  h("span", { class: "cl-due" }, c.mastered ? "mastered" : relativeDay(c.due)),
                ),
              ),
            ),
          )
        : null,
    );
  }

  function greeting() {
    const hr = new Date().getHours();
    return hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening";
  }

  // Lesson
  function renderLesson(state) {
    let conceptIndex = 0;
    let step = 0; // 0 learn, 1 explain, 2 quiz, 3 practice, 4 done
    const quizState = state.concepts.map(() => ({ index: 0, score: 0 }));
    const explainState = state.concepts.map(() => ({ text: "", result: null, busy: false }));

    const draw = () => {
      const c = state.concepts[conceptIndex];
      const steps = ["Learn", "Explain", "Quiz", "Practice"];
      const stepper = h(
        "div",
        { class: "stepper" },
        steps.map((label, i) =>
          h(
            "button",
            { class: `step ${i === step ? "active" : ""} ${i < step ? "done" : ""}`, onclick: () => ((step = i), draw()) },
            h("span", { class: "step-n" }, i < step ? icon("check", "sm") : String(i + 1)),
            h("span", {}, label),
          ),
        ),
      );

      const tabs =
        state.concepts.length > 1
          ? h(
              "div",
              { class: "tabs" },
              state.concepts.map((cc, i) => h("button", { class: `tab ${i === conceptIndex ? "active" : ""}`, onclick: () => ((conceptIndex = i), (step = 0), draw()) }, `${i + 1}. ${cc.name}`)),
            )
          : null;

      let body;
      if (step === 0) body = learnStep(c);
      else if (step === 1) body = explainStep(c, explainState[conceptIndex]);
      else if (step === 2) body = quizStep(c, quizState[conceptIndex]);
      else if (step === 3) body = practiceStep(c);
      else body = doneStep();

      screen(
        topbar(chip(state.providerLabel, "model")),
        h(
          "header",
          { class: "lesson-head" },
          h("div", { class: "eyebrow" }, `New lesson · from ${state.source}`),
          h("h1", {}, c.name),
          h("div", { class: "row tight" }, difficultyChip(c.difficulty), chip(c.language, "lang"), c.file ? chip(c.file, "file") : null),
          cardActions(c),
        ),
        state.note ? h("div", { class: "notice" }, prose(state.note)) : null,
        tabs,
        step < 4 ? stepper : null,
        h("div", { class: "step-body" }, body),
      );
    };

    const next = (label = "Continue") =>
      h(
        "div",
        { class: "row end" },
        button(
          [label, icon("arrow")],
          () => {
            if (step < 3) step++;
            else if (conceptIndex < state.concepts.length - 1) {
              conceptIndex++;
              step = 0;
            } else step = 4;
            draw();
          },
          "primary",
          { "data-next": true },
        ),
      );

    function learnStep(c) {
      return [
        h("p", { class: "summary" }, inline(c.summary)),
        h("div", { class: "callout" }, h("div", { class: "callout-title" }, icon("bulb", "sm"), "Why it matters"), h("div", {}, inline(c.whyItMatters))),
        h("h3", { class: "section-title" }, iconBox("book", "yellow"), "What the AI did"),
        h("div", { class: "prose" }, prose(c.explanation)),
        codeWindow(c.codeExcerpt, c.file || c.language),
        docsList(c.docs),
        next("Explain it back"),
      ];
    }

    // "Explain it back": one sentence in your own words, graded by the AI.
    function explainStep(c, es) {
      const area = h("textarea", {
        class: "explain-input",
        rows: "3",
        placeholder: `In one or two sentences: what is ${c.name}, and why would you use it?`,
        "aria-label": "Your explanation",
      });
      area.value = es.text;
      area.addEventListener("input", () => (es.text = area.value));
      const send = button([icon("zap"), es.busy ? "Checking…" : "Check my explanation"], () => {
        if (!area.value.trim()) return area.focus();
        es.text = area.value;
        es.busy = true;
        es.result = null;
        draw();
        explainCallbacks.set(c.id, (result) => {
          es.busy = false;
          es.result = result;
          if (state.concepts[conceptIndex] === c && step === 1) draw();
        });
        post({ type: "explain", id: c.id, text: es.text });
      }, "primary", { disabled: es.busy || undefined });
      area.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send.click();
      });

      const r = es.result;
      const verdicts = { solid: ["good", "check", "Solid!"], partial: ["almost", "bulb", "On the right track."], off: ["bad", "x", "Not quite."], error: ["bad", "x", ""] };
      const [cls, ic, title] = r ? verdicts[r.verdict] || verdicts.error : [];
      return [
        h("div", { class: "practice-card" },
          h("div", { class: "section-title" }, iconBox("edit", "purple"), "Explain it back"),
          h("p", { class: "muted" }, "Explaining a concept in your own words is the strongest way to remember it. Don't look back at the lesson: write what you understood."),
          area,
          h("div", { class: "row" }, send, h("span", { class: "muted small" }, "⌘↵ to send")),
        ),
        r
          ? h("div", { class: `grade ${cls}` },
              h("div", { class: "feedback-title" }, icon(ic, "sm"), title || "Couldn't check it"),
              h("div", {}, inline(r.feedback)),
              r.betterVersion ? h("div", { class: "better" }, h("span", { class: "muted small" }, "A clear way to say it"), h("p", {}, inline(r.betterVersion))) : null,
            )
          : null,
        h("div", { class: "row end" },
          r ? null : button("Skip", () => ((step = 2), draw()), "ghost"),
          r ? button("Try again", () => ((es.result = null), draw()), "ghost") : null,
          r ? h("span", {}, next("Quiz me")) : null,
        ),
      ];
    }

    function quizStep(c, qs) {
      if (qs.index >= c.quiz.length) {
        const pct = qs.score / c.quiz.length;
        return [
          h(
            "div",
            { class: "result" },
            ring(pct, `${qs.score}/${c.quiz.length}`, "correct"),
            h("h2", {}, pct === 1 ? "Perfect!" : pct >= 0.5 ? "Nice work!" : "Good start."),
            h("p", { class: "muted" }, pct === 1 ? "You really get this one." : "Re-read the lesson whenever you like. This concept will come back in your review."),
            h("div", { class: "row center" }, button("Retry quiz", () => ((qs.index = 0), (qs.score = 0), draw()), "ghost"), next("Practice")),
          ),
        ];
      }
      const q = c.quiz[qs.index];
      const nextBtn = button([qs.index + 1 < c.quiz.length ? "Next question" : "See my score", icon("arrow")], () => (qs.index++, draw()), "primary", { "data-next": true, hidden: true });
      return [
        h(
          "div",
          { class: "quiz-head" },
          h("span", { class: "muted small" }, `Question ${qs.index + 1} of ${c.quiz.length}`),
          h("div", { class: "pips" }, c.quiz.map((_, i) => h("i", { class: i < qs.index ? "done" : i === qs.index ? "now" : "" }))),
        ),
        questionView(q, (correct) => {
          if (correct) qs.score++;
          nextBtn.hidden = false;
          nextBtn.focus();
        }),
        h("div", { class: "row end" }, h("span", { class: "muted small kbd-hint" }, "Press 1–4 to answer, Enter to continue"), nextBtn),
      ];
    }

    function practiceStep(c) {
      const hint = h("div", { class: "callout hint", hidden: true }, h("div", { class: "callout-title" }, icon("bulb", "sm"), "Hint"), prose(c.exercise.hint));
      return [
        h("div", { class: "practice-card" }, h("div", { class: "section-title" }, iconBox("terminal", "orange"), "Your turn"), h("div", { class: "prose" }, prose(c.exercise.task))),
        codeWindow(c.exercise.starterCode, "starter code"),
        h(
          "div",
          { class: "row" },
          button([icon("code"), "Open in editor"], () => post({ type: "openExercise", id: c.id, which: "starter" }), "primary"),
          button([icon("zap"), "Check my answer"], () => post({ type: "checkExercise", id: c.id }), "secondary", { title: "AI feedback on the answer you wrote in the editor, without giving away the solution" }),
          button([icon("bulb"), "Hint"], () => (hint.hidden = !hint.hidden), "secondary"),
          button([icon("eye"), "Show solution"], () => post({ type: "openExercise", id: c.id, which: "solution" }), "ghost"),
        ),
        h("p", { class: "muted small" }, "Write your answer in the editor tab, then press “Check my answer”: the AI tells you what's right and what's missing."),
        hint,
        next(conceptIndex < state.concepts.length - 1 ? "Next concept" : "Finish lesson"),
      ];
    }

    function doneStep() {
      setTimeout(() => confetti(app), 50);
      return [
        h(
          "div",
          { class: "result" },
          h("div", { class: "empty-art" }, iconBox("cap", "orange")),
          h("h2", {}, "Lesson complete!"),
          h("p", { class: "muted" }, `${state.concepts.length} concept${state.concepts.length > 1 ? "s" : ""} added to your deck. Your first review is tomorrow. That's when remembering it counts.`),
          h("div", { class: "row center" }, button("Go to dashboard", () => post({ type: "home" }), "primary", { "data-next": true }), button("Learn from more changes", () => post({ type: "learnChanges" }), "ghost")),
        ),
      ];
    }

    draw();
  }

  // Review
  function renderReview(state) {
    const queue = state.concepts.slice();
    let index = 0;
    let score = 0;
    const missed = [];

    const draw = () => {
      if (index >= queue.length) {
        post({ type: "reviewFinished", practice: state.practice });
        const pct = score / queue.length;
        const streak = state.practice ? state.streak : Math.max(state.streak, 1);
        screen(
          topbar(!state.practice ? chip([icon("flame", "sm"), `${streak}-day streak`], "streak") : null),
          h(
            "div",
            { class: "result big-result" },
            ring(pct, `${Math.round(pct * 100)}%`, `${score} of ${queue.length}`),
            h("h1", {}, state.practice ? "Practice done!" : pct === 1 ? "Flawless review!" : "Review done!"),
            h("p", { class: "muted" }, state.practice ? "Practice answers don't change your schedule." : "Concepts you missed come back tomorrow. The ones you got right come back later and later."),
            missed.length ? h("div", { class: "missed" }, h("div", { class: "eyebrow" }, "To brush up"), h("div", { class: "row tight center" }, missed.map((n) => chip(n, "lang")))) : null,
            h("div", { class: "row center" }, button("Back to dashboard", () => post({ type: "home" }), "primary", { "data-next": true })),
          ),
        );
        if (pct >= 0.8) setTimeout(() => confetti(app), 300);
        return;
      }

      const c = queue[index];
      const q = c.quiz[c.nextQuestion % c.quiz.length];
      const nextBtn = button([index + 1 < queue.length ? "Next card" : "Finish", icon("arrow")], () => (index++, draw()), "primary", { "data-next": true, hidden: true });
      const refresher = h(
        "div",
        { class: "callout refresher", hidden: true },
        h("div", { class: "callout-title" }, icon("book", "sm"), "Quick refresher"),
        h("p", {}, inline(c.summary)),
        h("div", { class: "prose" }, prose(c.explanation)),
        codeWindow(c.codeExcerpt, c.file || c.language),
        docsList(c.docs),
      );

      screen(
        topbar(h("span", { class: "muted small" }, state.practice ? "Practice mode" : `${state.total} in deck`)),
        h(
          "div",
          { class: "review-head" },
          h("div", { class: "eyebrow" }, state.practice ? "Practice" : "Daily review"),
          h("div", { class: "counter" }, `${index + 1} / ${queue.length}`),
        ),
        h("div", { class: "progress" }, h("div", { class: "bar", style: `width:${(index / queue.length) * 100}%` })),
        h(
          "section",
          { class: "flashcard" },
          h("div", { class: "row tight" }, chip(c.language, "lang"), difficultyChip(c.difficulty)),
          h("h2", { class: "flash-title" }, c.name),
          questionView(q, (correct) => {
            if (correct) score++;
            else {
              missed.push(c.name);
              refresher.hidden = false;
            }
            if (!state.practice) post({ type: "reviewAnswer", id: c.id, correct });
            nextBtn.hidden = false;
            nextBtn.focus();
          }),
          refresher,
          h("div", { class: "row end" }, h("span", { class: "muted small kbd-hint" }, "1–4 to answer · Enter to continue"), nextBtn),
        ),
      );
    };
    draw();
  }

  // ───────────────────────── router ─────────────────────────

  function render(state) {
    switch (state.mode) {
      case "loading":
        return renderLoading(state);
      case "error":
        return renderError(state);
      case "home":
        return renderHome(state);
      case "lesson":
        return renderLesson(state);
      case "review":
        return renderReview(state);
    }
  }

  window.addEventListener("message", (event) => {
    if (event.data && event.data.type === "state") render(event.data.state);
    if (event.data && event.data.type === "explainResult") {
      const cb = explainCallbacks.get(event.data.id);
      explainCallbacks.delete(event.data.id);
      if (cb) cb(event.data.error ? { verdict: "error", feedback: event.data.error, betterVersion: "" } : event.data.result);
    }
  });
  post({ type: "ready" });
})();
