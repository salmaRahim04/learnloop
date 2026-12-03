# Developing LearnLoop

```bash
npm install
npm run build        # bundles to dist/extension.js
npm run typecheck
```

Open this folder in VS Code and press **F5**. A second VS Code window ([Extension Development Host]) opens with the extension loaded. Open any git project there, make a change, and run *LearnLoop: Learn from my latest changes*. The companion page is then at http://127.0.0.1:4747.

## Install your local build in VS Code

```bash
npm run package                 # creates learnloop-<version>.vsix
code --install-extension learnloop-<version>.vsix --force
```

Then reload the window (*Developer: Reload Window*).

## Publish a new version

1. Bump `version` in `package.json` and add an entry to `CHANGELOG.md`.
2. `npm run package` (typecheck + production build + `.vsix`).
3. VS Code Marketplace: `npm run publish:vscode` (needs `npx vsce login <publisher>` once).
4. Open VSX (Cursor, VSCodium, Windsurf): `npm run publish:openvsx` (needs `OVSX_PAT` set, or `-p <token>`).

## Project layout

```
src/extension.ts   commands, status bar, daily reminder, notes server start
src/git.ts         collects uncommitted changes / last commit
src/llm.ts         Claude (Anthropic SDK, structured outputs) or Copilot (vscode.lm)
src/prompts.ts     the mentor prompt
src/schema.ts      lesson JSON schema (zod) and validation
src/store.ts       concept deck, notes, exercise attempts, SM-2 scheduling (VS Code globalState)
src/panel.ts       webview panel host, opening exercises in an editor
src/webapp.ts      companion web page server (127.0.0.1:4747)
media/panel.*      lesson / quiz / review UI inside VS Code
media/app.*        companion web page (memory cards, concepts & exercises)
media/icon.png     Marketplace icon
```

## Ideas

- Detect AI edits automatically (large multi-line inserts) and offer a lesson
- Exercises checked by the AI ("submit my answer")
- Export the deck to Anki
