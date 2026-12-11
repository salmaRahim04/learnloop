# Changelog

## 0.2.0

- **Try a sample lesson:** see the whole loop in 2 minutes, with no setup and no AI. The welcome screen opens once after install.
- **Lessons offered at the right moment:** after a big change (an AI edit, an agent writing files, a large paste), LearnLoop offers a lesson. It checks the size with git, asks at most once every 20 minutes, and sends nothing unless you accept. Settings: `learnloop.suggestLessons`, `learnloop.suggestMinLines`.
- **Check my answer:** AI feedback on your exercise (correct, almost, or not yet, with a hint), without revealing the solution. In VS Code (buttons above the exercise) and on the companion page. A correct answer is saved as done.

## 0.1.0 (preview)

First public release.

- Lessons from your latest AI changes, or from selected code: 1–2 concepts, each explained with your own code, with a 3-question quiz and an exercise.
- Daily spaced-repetition review in VS Code, with a status bar counter and a daily reminder.
- Companion web page at http://127.0.0.1:4747: memory cards, concepts & exercises, notes, your answers next to the corrections, and Open in editor.
- Works with GitHub Copilot (no setup) or your own Claude API key (default model: Claude Haiku 5.5).
