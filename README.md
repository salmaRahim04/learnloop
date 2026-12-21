# LearnLoop: learn from the code AI writes

AI assistants write code fast, but you only learn by understanding it and writing it yourself.
LearnLoop reads what your AI assistant just changed in your project and turns it into **memory cards**: a question, the explanation, and an exercise with its correction.

## What you get

- **A short lesson** on the 1–2 concepts worth learning from the change, explained with your own code.
- **Explain it back.** Before the quiz, explain the concept in your own words. The AI grades it and shows a clear way to say it.
- **A quiz** of 3 questions per concept.
- **An exercise** where you write the concept yourself. Press **Check my answer** and the AI tells you what's right and what's missing, without giving away the solution. Then compare with the correction.
- **Lessons offered at the right moment.** When a big change lands (an AI edit, an agent writing files, a large paste), LearnLoop offers to turn it into a 2-minute lesson. Nothing is sent unless you click **Learn from it**.
- **Links to the official docs** (MDN, React, Python…) to go deeper on each concept.
- **No duplicates.** Learn the same concept twice and the existing card gets stronger, instead of a second card appearing.
- **Lessons at your level.** Pick Beginner, Junior, Intermediate or Advanced on the dashboard: concepts too basic for you are skipped. Press **I already know this** on any card and that concept is never taught again, or **Delete card** to remove a wrong lesson.
- **A daily review.** Concepts come back on a spaced-repetition schedule: the ones you miss come back tomorrow, the ones you know come back later and later.
- **A companion web page** at `http://127.0.0.1:4747` with your memory cards, every concept, your exercises, your notes, and a **Skills map** to share.
- **Export to Anki** if you already review there.

## Getting started

New here? Run **LearnLoop: Try a sample lesson**. It needs no setup and no AI, and shows the whole loop in 2 minutes.

1. Let your AI assistant (Copilot, Claude, Cursor…) change some code in a project that uses git.
2. Open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and run **LearnLoop: Learn from my latest changes**.
   Or just wait: after a big change, LearnLoop offers the lesson itself.
   You can also select code and choose **Learn from selected code** from the right-click menu.
3. Read the lesson, take the quiz, and try the exercise. Above the exercise in the editor, click **✅ Check my answer** for feedback.
4. Come back each day: the status bar shows how many concepts are due. Review them in VS Code, or on the web page under **Memory cards**.

## Which AI writes the lessons

- **GitHub Copilot, no setup:** if you're signed in to Copilot (the free plan works), LearnLoop uses Copilot's models through VS Code.
- **Your own Claude key:** run **LearnLoop: Set Anthropic API key**. The key is kept in VS Code's secret storage. The default model is Claude Haiku 5.5, which is fast and cheap. Set `learnloop.anthropicModel` to `claude-opus-5-5` for the most thorough lessons.

In editors without Copilot (Cursor, VSCodium, Windsurf…), use your own Claude key.

## Privacy

- To write a lesson, check an exercise answer or grade an explanation, LearnLoop sends the code you choose to the AI provider you use: GitHub Copilot or Anthropic. By default that is your uncommitted changes, or your last commit if there are none; with **Learn from selected code**, only your selection. Files that may hold secrets (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`) and lock files are never sent. When LearnLoop notices a big change, it only counts the changed lines with git on your machine: nothing is sent until you click **Learn from it**. Nothing is sent at any other time.
- Lessons, notes, exercises and review history stay on your computer, in VS Code's storage.
- The companion web page is served by VS Code itself on `127.0.0.1` (your own machine only), and it accepts changes only from its own page. It runs only while VS Code is open.

## The companion web page

Open it with **LearnLoop: Open notes app**, the **📒 Notes & exercises** button on the dashboard, or go to `http://127.0.0.1:4747`.

- **Memory cards:** the daily review as cards. Answer with the mouse or keys 1–4 to see the explanation, your notes and the exercise correction. *Practice all* goes through every card without changing your schedule.
- **Concepts & exercises:** each concept with its exercise, explanation and your notes. Write the exercise on the page and press **Done, show the correction** to see your answer next to the correction.
  Press **Check my answer** for AI feedback first: a correct answer is saved as done.
  Or press **Open in editor** to write it in VS Code, then click **✅ Check my answer** above your code.
- **Skills map:** how many concepts you've learned, by language, with what you've mastered. Take a screenshot to share it, press **Copy as text**, or **Export to Anki**.

## Commands

| Command | What it does |
|---|---|
| LearnLoop: Learn from my latest changes | Reads your uncommitted changes (or your last commit if there are none) and writes a lesson |
| LearnLoop: Learn from selected code | Same, for the code you selected. Also in the right-click menu |
| LearnLoop: Try a sample lesson | A built-in lesson to see how it works, with no setup |
| LearnLoop: Open dashboard | Your concepts and what's due. The status bar item opens it too |
| LearnLoop: Start daily review | Quizzes you on the concepts due today |
| LearnLoop: Open notes app | Opens the companion web page in your browser |
| LearnLoop: Check my answer | AI feedback on the exercise in the current editor tab. Also a button above the exercise |
| LearnLoop: Save exercise as done | Saves the exercise in the current editor tab as finished |
| LearnLoop: Export deck to Anki | Saves a file you can import in Anki (File → Import): one card per quiz question and exercise |
| LearnLoop: Set / Remove Anthropic API key | Stores or removes your Claude key |

## Settings

| Setting | Default | |
|---|---|---|
| `learnloop.provider` | `auto` | `auto` uses your Claude key if one is set, otherwise Copilot. Or force `copilot` / `anthropic` |
| `learnloop.anthropicModel` | `claude-haiku-5-5` | Claude model for lessons |
| `learnloop.level` | `junior` | Your level: `beginner`, `junior`, `intermediate` or `advanced`. Concepts too basic for it are skipped. Also on the dashboard |
| `learnloop.maxDiffChars` | `60000` | Largest change sent to the AI. For bigger changes (or an AI model with a smaller limit), LearnLoop picks the most instructive files and tells you which ones |
| `learnloop.dailyReminder` | `true` | A reminder once a day when concepts are due |
| `learnloop.suggestLessons` | `true` | Offer a lesson after a big change (at most once every 20 minutes) |
| `learnloop.suggestMinLines` | `30` | How many new lines a change needs before LearnLoop offers a lesson |
| `learnloop.webPort` | `4747` | Port of the companion web page. Reload the window after changing it |

## Known limits

- A change with many files doesn't fit in one lesson. LearnLoop starts with the most instructive files; run it again for the others. The AI also sees the names of some files that were left out.
- With several VS Code windows open, the first one serves the web page.
- **Open in editor** opens the exercise in VS Code, but your browser stays in front: switch to VS Code to see it.

## Feedback

LearnLoop is in preview. Report bugs and share ideas on [GitHub](https://github.com/salmaRahim04/learnloop/issues).
