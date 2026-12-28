# ai-marketplace

This repository is a plugin marketplace for AI agents. Its name is `hardcodevibes`.

## Rules

- Write all content in Simple English: short sentences, common words, active voice.
- Git is read-only. You may run commands such as `status`, `log` and `diff`. Never run commands such as
  `add`, `commit`, `push`, `tag` or `config`. The maintainer runs them. Only tests may create their own
  repository in a temporary folder.
- No GitHub token. Send only anonymous GET requests to GitHub.
- Use no npm packages. Node.js 24 is enough.
- Start every `.mjs` file with these lines:

  ```js
  // Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
  // Licensed under the MIT License. See LICENSE in the project root for details.
  // SPDX-License-Identifier: MIT
  ```

- When you change a plugin, raise the version in both manifests: `.claude-plugin/plugin.json` and
  `plugin.json`. Both have the same value. The catalogs have no version.
- Tests never use the network.

## Tests

Run these commands in the root of the repository:

```sh
node --test "test/**/*.test.mjs"
claude plugin validate .
claude plugin validate ./plugins/exceljs-tools
claude plugin validate ./plugins/asocialmedia-tools
```

`test/marketplace.test.mjs` expects the version number. Change it there, too.

## asocialmedia-tools

The recorder (`recorder/run.ts` and `scripts/lib/recorder.mjs`) and the film of `write-aitoolbelt-posts` depend on
`scripts/demos` of the project vscode-aitoolbelt. When that folder changes, check that `setup`, `record` and `render`
still work.

The end card in `film/film.js` has its own copy of the address of AI ToolBelt and of the name HardCodeVibes. Change it
together with `config.json`.

`write-exceljs-posts` has its own copies of `base.mjs`, `session.mjs`, `lock.mjs` and `texts.mjs`, because each skill folder must work alone.
When you fix a bug in one copy, check the other one. It also uses the browser and the system libraries in the cache of AI ToolBelt
(`demosDir` in `config.json`). When the original exceljs has a new stable release, change `originalVersion` in `config.json`.
