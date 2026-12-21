# Changelog

## 0.4.1

- Same as 0.4.0, released under a new version number for Open VSX.

## 0.4.0

- **Your level, on the dashboard:** choose Beginner, Junior, Intermediate or the new **Advanced**. Each level tells the AI which concepts are too basic for you, so an experienced developer isn't taught `map()` or `async/await`. At Advanced, a change with nothing new gives no lesson instead of a basic one.
- **I already know this:** removes a card and remembers the concept, so LearnLoop never teaches it again. In the lesson panel and on the web page.
- **Delete card:** removes a card you don't want, for example when a lesson is wrong. A later lesson can teach that concept again.

## 0.3.3

- **Better lessons from big changes:** when a change has too many files to send whole, LearnLoop picks the most instructive ones on your machine (real code before docs, config and generated files) instead of cutting at the first files. In long files it keeps the most interesting functions.
- The lesson says which files it used. Run **Learn from my latest changes** again and it moves on to files that haven't given a lesson yet.

## 0.3.2

- Fixed "Message exceeds token limit" on large changes: LearnLoop now fits the code to the AI model's own limit, retries with less code if needed, and tells you how much was sent.

## 0.3.1

- The companion web page now has a dark mode and follows your VS Code theme, so it matches the LearnLoop panel.

## 0.3.0

- **Explain it back:** before the quiz, explain the concept in a sentence or two. The AI says whether it's solid, on the right track, or not quite, and shows a clear way to say it. Your explanation is saved with the concept.
- **Skills map:** a new tab on the companion page with everything you've learned: concepts by language, mastered cards, exercises done, your streak. Made to screenshot and share, or copy as text.
- **Official docs links:** each lesson links to 1–2 pages of the official docs (MDN, React, Python…), shown as "Go deeper".
- **No duplicate cards:** learning the same concept again (for example "useEffect cleanup" twice) strengthens the existing card with the new questions and code instead of creating a second one.
- **Export to Anki:** run **LearnLoop: Export deck to Anki**, or use the button on the Skills map. One card per quiz question and per exercise, tagged by language and concept.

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
