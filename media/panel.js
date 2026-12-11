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
          copy.textContent = "Copied ✓";
          setTimeout(() => (copy.textContent = "Copy"), 1400);
        },
      },
      "Copy",
    );
    return h(
      "div",
      { class: "codewin" },
      h("div", { class: "codewin-bar" }, h("span", { class: "dots" }, h("i"), h("i"), h("i")), h("span", { class: "codewin-title" }, title || "snippet"), copy),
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
    const colors = ["var(--accent)", "var(--accent-2)", "var(--good)", "#ffb547", "#ff6b9a"];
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
        h("div", { class: "feedback-title" }, correct ? "✨ Correct!" : "Not quite. Here's why:"),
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

  function topbar(right) {
    return h(
      "div",
      { class: "topbar" },
      h("button", { class: "brand", onclick: () => post({ type: "home" }), title: "Dashboard" }, h("span", { class: "logo" }, "∞"), h("span", {}, "LearnLoop")),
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
        h("div", { class: "empty-art" }, "🧭"),
        h("h2", {}, state.title || "Heads up"),
        h("div", { class: "muted" }, prose(state.message)),
        h("div", { class: "row center" }, button("Try again", () => post({ type: "learnChanges" }), "primary"), button("Go to dashboard", () => post({ type: "home" }))),
      ),
    );
  }

  // Dashboard
  function renderHome(state) {
    const st = state.stats;
    const tile = (value, label, kind, ic) => h("div", { class: `tile ${kind || ""}` }, h("div", { class: "tile-ic" }, ic), h("div", { class: "tile-value" }, String(value)), h("div", { class: "tile-label" }, label));

    const hero =
      st.total === 0
        ? h(
            "section",
            { class: "hero" },
            h("div", { class: "eyebrow" }, "Welcome 👋"),
            h("h1", {}, "Learn from the code ", h("span", { class: "grad" }, "AI writes for you")),
            h("p", { class: "lead" }, "Let your AI assistant write some code, then turn it into a short lesson, a quiz and an exercise. LearnLoop brings each concept back right before you'd forget it."),
            h(
              "div",
              { class: "row" },
              button("🎓 Try a sample lesson", () => post({ type: "trySample" }), "primary big", { "data-next": true }),
              button("✨ Learn from my latest changes", () => post({ type: "learnChanges" }), "secondary big"),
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
            h("h1", {}, st.dueToday ? ["You have ", h("span", { class: "grad" }, `${st.dueToday} concept${st.dueToday > 1 ? "s" : ""}`), " to review"] : ["You're ", h("span", { class: "grad" }, "all caught up"), " 🎉"]),
            h("p", { class: "lead" }, st.dueToday ? `About ${Math.max(1, Math.round(st.dueToday * 0.5))} minute${st.dueToday > 2 ? "s" : ""}. Keep your streak going!` : "Come back tomorrow, or learn something new from your latest changes."),
            h(
              "div",
              { class: "row" },
              st.dueToday ? button(`Start review →`, () => post({ type: "startReview" }), "primary big", { "data-next": true }) : null,
              button("✨ Learn from latest changes", () => post({ type: "learnChanges" }), st.dueToday ? "secondary big" : "primary big"),
              st.total > 0 ? button("Practice all", () => post({ type: "startReview", all: true }), "ghost big") : null,
              st.total > 0 ? button("📒 Notes & exercises", () => post({ type: "openNotesApp" }), "ghost big") : null,
            ),
          );

    screen(
      topbar(st.streak ? chip(`🔥 ${st.streak}-day streak`, "streak") : null),
      state.notice ? h("div", { class: "notice" }, state.notice) : null,
      hero,
      st.total
        ? h(
            "section",
            { class: "tiles" },
            tile(st.dueToday, "Due today", "t-due", "⏰"),
            tile(st.total, "Concepts", "t-total", "📚"),
            tile(st.mastered, "Mastered", "t-master", "🏆"),
            tile(st.streak, "Day streak", "t-streak", "🔥"),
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
    return hr < 12 ? "Good morning ☀️" : hr < 18 ? "Good afternoon 👋" : "Good evening 🌙";
  }

  // Lesson
  function renderLesson(state) {
    let conceptIndex = 0;
    let step = 0; // 0 learn, 1 quiz, 2 practice, 3 done
    const quizState = state.concepts.map(() => ({ index: 0, score: 0 }));

    const draw = () => {
      const c = state.concepts[conceptIndex];
      const steps = ["Learn", "Quiz", "Practice"];
      const stepper = h(
        "div",
        { class: "stepper" },
        steps.map((label, i) =>
          h(
            "button",
            { class: `step ${i === step ? "active" : ""} ${i < step ? "done" : ""}`, onclick: () => ((step = i), draw()) },
            h("span", { class: "step-n" }, i < step ? "✓" : String(i + 1)),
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
      else if (step === 1) body = quizStep(c, quizState[conceptIndex]);
      else if (step === 2) body = practiceStep(c);
      else body = doneStep();

      screen(
        topbar(chip(state.providerLabel, "model")),
        h(
          "header",
          { class: "lesson-head" },
          h("div", { class: "eyebrow" }, `New lesson · from ${state.source}`),
          h("h1", {}, c.name),
          h("div", { class: "row tight" }, difficultyChip(c.difficulty), chip(c.language, "lang"), c.file ? chip(c.file, "file") : null),
        ),
        state.note ? h("div", { class: "notice" }, state.note) : null,
        tabs,
        step < 3 ? stepper : null,
        h("div", { class: "step-body" }, body),
      );
    };

    const next = (label = "Continue →") =>
      h(
        "div",
        { class: "row end" },
        button(
          label,
          () => {
            if (step < 2) step++;
            else if (conceptIndex < state.concepts.length - 1) {
              conceptIndex++;
              step = 0;
            } else step = 3;
            draw();
          },
          "primary",
          { "data-next": true },
        ),
      );

    function learnStep(c) {
      return [
        h("p", { class: "summary" }, inline(c.summary)),
        h("div", { class: "callout" }, h("div", { class: "callout-title" }, "💡 Why it matters"), h("div", {}, inline(c.whyItMatters))),
        h("h3", {}, "What the AI did"),
        h("div", { class: "prose" }, prose(c.explanation)),
        codeWindow(c.codeExcerpt, c.file || c.language),
        next("Quiz me →"),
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
            h("h2", {}, pct === 1 ? "Perfect! 🎯" : pct >= 0.5 ? "Nice work! 💪" : "Good start 🌱"),
            h("p", { class: "muted" }, pct === 1 ? "You really get this one." : "Re-read the lesson whenever you like. This concept will come back in your review."),
            h("div", { class: "row center" }, button("Retry quiz", () => ((qs.index = 0), (qs.score = 0), draw()), "ghost"), next("Practice →")),
          ),
        ];
      }
      const q = c.quiz[qs.index];
      const nextBtn = button(qs.index + 1 < c.quiz.length ? "Next question →" : "See my score →", () => (qs.index++, draw()), "primary", { "data-next": true, hidden: true });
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
      const hint = h("div", { class: "callout hint", hidden: true }, h("div", { class: "callout-title" }, "🧩 Hint"), prose(c.exercise.hint));
      return [
        h("div", { class: "practice-card" }, h("div", { class: "eyebrow" }, "Your turn"), h("div", { class: "prose" }, prose(c.exercise.task))),
        codeWindow(c.exercise.starterCode, "starter code"),
        h(
          "div",
          { class: "row" },
          button("⌨️ Open in editor", () => post({ type: "openExercise", id: c.id, which: "starter" }), "primary"),
          button("✅ Check my answer", () => post({ type: "checkExercise", id: c.id }), "secondary", { title: "AI feedback on the answer you wrote in the editor, without giving away the solution" }),
          button("🧩 Hint", () => (hint.hidden = !hint.hidden), "secondary"),
          button("👀 Show solution", () => post({ type: "openExercise", id: c.id, which: "solution" }), "ghost"),
        ),
        h("p", { class: "muted small" }, "Write your answer in the editor tab, then press “Check my answer”: the AI tells you what's right and what's missing."),
        hint,
        next(conceptIndex < state.concepts.length - 1 ? "Next concept →" : "Finish lesson ✓"),
      ];
    }

    function doneStep() {
      setTimeout(() => confetti(app), 50);
      return [
        h(
          "div",
          { class: "result" },
          h("div", { class: "empty-art" }, "🎓"),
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
          topbar(!state.practice ? chip(`🔥 ${streak}-day streak`, "streak") : null),
          h(
            "div",
            { class: "result big-result" },
            ring(pct, `${Math.round(pct * 100)}%`, `${score} of ${queue.length}`),
            h("h1", {}, state.practice ? "Practice done!" : pct === 1 ? "Flawless review! 🏆" : "Review done! 🎉"),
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
      const nextBtn = button(index + 1 < queue.length ? "Next →" : "Finish ✓", () => (index++, draw()), "primary", { "data-next": true, hidden: true });
      const refresher = h(
        "div",
        { class: "callout refresher", hidden: true },
        h("div", { class: "callout-title" }, "📖 Quick refresher"),
        h("p", {}, inline(c.summary)),
        h("div", { class: "prose" }, prose(c.explanation)),
        codeWindow(c.codeExcerpt, c.file || c.language),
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
  });
  post({ type: "ready" });
})();
