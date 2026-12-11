import { ConceptLesson } from "./schema";

/** Built-in lesson for the first run: shows the whole loop without needing an AI or a git change. */
export const SAMPLE_LESSON: ConceptLesson = {
  name: "Debouncing",
  language: "JavaScript",
  difficulty: "intermediate",
  file: "src/SearchBar.js",
  summary: "Wait until the user stops typing before running an expensive function.",
  whyItMatters:
    "Without it, a search box sends one request per keystroke: slow, costly, and old results can arrive after new ones and overwrite them.",
  explanation:
    "Imagine your AI assistant just added search-as-you-type to a project. Instead of calling `fetchResults` on every keystroke, it wrapped it in `debounce(fetchResults, 300)`.\n\n" +
    "`debounce` returns a new function that keeps one `timer` in a closure. Each call cancels the previous timer with `clearTimeout` and starts a new one with `setTimeout`. The real function only runs when 300 ms pass without a new call.\n\n" +
    "So typing \"react hooks\" quickly sends 1 request instead of 11. The same pattern is used for window resize handlers, autosave and form validation.",
  codeExcerpt:
    "function debounce(fn, ms) {\n  let timer;\n  return (...args) => {\n    clearTimeout(timer);\n    timer = setTimeout(() => fn(...args), ms);\n  };\n}\n\nconst search = debounce(fetchResults, 300);\ninput.addEventListener(\"input\", (e) => search(e.target.value));",
  quiz: [
    {
      question: "The user types 6 letters quickly, then stops. How many times does `fetchResults` run?",
      choices: ["6 times", "Once, 300 ms after the last letter", "Once, right after the first letter", "Never"],
      answerIndex: 1,
      explanation:
        "Every keystroke calls `clearTimeout`, cancelling the previous timer. Only the last timer survives, and it fires 300 ms after typing stops.",
    },
    {
      question: "What would break if `let timer;` were moved inside the returned function?",
      choices: [
        "Nothing, it works the same",
        "Each call would get its own timer, so no call is ever cancelled",
        "The function would run immediately",
        "It would throw a ReferenceError",
      ],
      answerIndex: 1,
      explanation:
        "The timer has to survive between calls. Inside the returned function, each call creates a fresh `timer`, so `clearTimeout` never cancels the earlier ones and every keystroke still fires.",
    },
    {
      question: "Which situation is the best fit for debouncing?",
      choices: [
        "Running code exactly once when the page loads",
        "Saving a draft after the user stops typing",
        "Sorting an array",
        "Reading a value from localStorage",
      ],
      answerIndex: 1,
      explanation:
        "Debouncing is for bursts of events where only the final state matters, like autosave after typing stops.",
    },
  ],
  docs: [
    { title: "MDN: setTimeout()", url: "https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout" },
    { title: "MDN: clearTimeout()", url: "https://developer.mozilla.org/en-US/docs/Web/API/Window/clearTimeout" },
  ],
  exercise: {
    task: "Write `debounce(fn, ms)`: it returns a function that only calls `fn` (with the latest arguments) once `ms` milliseconds have passed without a new call.",
    starterCode: "function debounce(fn, ms) {\n  // your code\n}\n\n// Try it:\nconst log = debounce((x) => console.log(x), 200);\nlog(1); log(2); log(3); // should print only 3",
    hint: "Keep one timer outside the returned function. On every call, cancel it, then start a new one.",
    solution:
      "function debounce(fn, ms) {\n  let timer;\n  return (...args) => {\n    clearTimeout(timer);\n    timer = setTimeout(() => fn(...args), ms);\n  };\n}",
  },
};
