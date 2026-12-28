# write-exceljs-posts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the skill write-exceljs-posts to the plugin asocialmedia-tools: three posts and one before/after picture from the changes between two git tags of the fork HardCodeVibes/exceljs.

**Architecture:** SKILL.md guides the agent, which chooses the changes and writes the texts, a small demo program and the title of the picture. A Node.js script finds the range, runs the demo with the published npm packages, draws the picture with headless Chromium and checks all files. Code and output in the picture come only from the demo and its measured result.

**Tech Stack:** Node.js 24 (ES modules, node:test), git, npm, chrome-headless-shell, Claude Code plugin format.

**Spec:** docs/superpowers/specs/2026-12-28-write-exceljs-posts-design.md

All paths are relative to /workspace/ai-marketplace. OLD means plugins/asocialmedia-tools/skills/write-aitoolbelt-posts. SKILL means plugins/asocialmedia-tools/skills/write-exceljs-posts, and lib means SKILL/scripts/lib.

## Global Constraints

- **No git writes.** Do not run add, commit, switch, branch, tag, fetch, pull, push, stash or config. This plan has no commit steps. The last task gives Marcel the commands. Only tests may create their own repository in a temp folder.
- Change nothing in OLD and nothing in /workspace/exceljs. SKILL imports nothing from OLD: its folder must work when it is copied alone.
- The skill has no package.json and no npm packages of its own. Node.js 24.
- Tests: `node --test "test/**/*.test.mjs"` from the repository root. They use no network, no npm and no browser.
- Every text is in Simple English: short sentences, common words, active voice, no idioms.
- Every .mjs and .cjs file starts with the three license lines of CLAUDE.md.
- Programs run without a shell.
- Fix only problems that can happen with realistic data. Write rare cases down as limits.
- Picture: PNG, 2160 x 2700, below 1,000,000 bytes, name `<YYYYMMDDhhmmss>_exceljs.png`.
- Hashtags: `#OpenSource`, `#NodeJS`, `#Excel`, `#VibeCoding`, `#HardCodeVibes`.
- Addresses: `https://github.com/HardCodeVibes/exceljs` and `https://hardcodevibes.github.io/`.
- Files for Marcel must be below /workspace.

## Review Focus

1. The change is not in the range, because FROM and TO print the same: a clear `no-difference`, never a picture with the original as "before". (Task 3)
2. The demo prints a time or a random value, so each run is different: the error `unstable` with both outputs. (Task 3)
3. The old version hangs or uses all memory, as in v5.0.5: this is a result with a fixed sentence, not a failure of the command. (Task 3)
4. The output has HTML such as `<b>` or a long error message in one line: it is shown as text and wraps, and text that does not fit is an error. (Task 4)
5. Marcel changes demo.cjs after the picture was made: `check` says that the result and the picture are old. (Task 4)

## Files

| File | Responsibility |
| --- | --- |
| SKILL/SKILL.md | The flow, the hard rules, the errors |
| SKILL/references/posts.md, demo.md | How to write posts; how to write demo.cjs and picture.json |
| SKILL/config.json | Folders, packages, addresses, hashtags, limits |
| SKILL/scripts/posts.mjs | Command line: reads arguments, prints one JSON object |
| SKILL/scripts/runner.cjs | Starts one demo and stores an error as data |
| lib/base.mjs, session.mjs, lock.mjs | Copies from OLD, with the changes in Task 1 |
| lib/range.mjs | Git tags with rc, range, changes |
| lib/npm.mjs | Registry data, installed packages |
| lib/demo.mjs | Runs the demo, chooses "before", reads the shown code |
| lib/picture.mjs | Checks picture.json, finds the browser, draws and checks the picture |
| lib/texts.mjs | Checks of the posts and the alt text |
| SKILL/picture/picture.html, fonts/ | Draws the picture |
| test/exceljs-posts-range, -texts, -demo, -picture, -skill (.test.mjs) | Tests |

Commands of posts.mjs. Success prints `{"ok": true, ...}`, an error prints `{"ok": false, "code", "message", "details"}` and exits with 1:

| Command | Result |
| --- | --- |
| `start [FROM] [TO] [--folder PATH]` | Range, changes, npm data and the new session folder |
| `demo FOLDER FROM TO` | Runs demo.cjs and writes result.json |
| `picture FOLDER` | Draws the picture and deletes the older one |
| `check FOLDER` | Problems and warnings of all files |

---

### Task 1: Range, npm data and session folder

**Files:** Create SKILL/config.json, SKILL/scripts/posts.mjs, lib/base.mjs, lib/session.mjs, lib/lock.mjs, lib/range.mjs, lib/npm.mjs. Test: test/exceljs-posts-range.test.mjs.

**Interfaces, produces:**

- config.json:

  ```json
  {
    "repoDir": "/workspace/exceljs",
    "aitoolsDir": "/workspace/.aitools",
    "sessionPath": "social-media/exceljs",
    "cacheDir": "~/.cache/exceljs-posts",
    "demosDir": "~/.cache/aitoolbelt-demos",
    "registryUrl": "https://registry.npmjs.org/",
    "originalPackage": "exceljs",
    "originalVersion": "4.4.0",
    "forkPackage": "@hardcodevibes/exceljs",
    "productUrl": "https://github.com/HardCodeVibes/exceljs",
    "projectUrl": "https://hardcodevibes.github.io/",
    "projectName": "HardCodeVibes",
    "posts": {
      "linkedin": { "max": 3000, "aimMin": 600, "aimMax": 1200, "firstParagraph": 140 },
      "bluesky": { "max": 300 },
      "mastodon": { "max": 500, "linkLength": 23 },
      "altText": { "max": 1500 }
    },
    "hashtags": ["#OpenSource", "#NodeJS", "#Excel", "#VibeCoding", "#HardCodeVibes"]
  }
  ```

- base.mjs: `PostsError`, `loadConfig`, `expandHome`, `run`, `runStep`, `stopPrograms` as in OLD. Two changes: `run(file, args, {cwd, env, cleanEnv, timeoutMs})` uses only `env` when `cleanEnv` is true, and the errors `timeout` and `program-failed` have `details.stderr` (last 4000 characters).
- session.mjs: `createSession`, `fileStamp`, and lock.mjs: `withLock`, both unchanged.
- range.mjs: `parseTag(text) -> string | null`, `compareTags(a, b) -> number`, `findRange(tags, args) -> {from, to}`, `readTags`, `readChanges({run, repoDir, from, to}) -> {commits: [{sha, subject, body}], files, unreleased}`
- npm.mjs: `readRegistry({config, from, to, fetch}) -> {from: boolean, to: boolean, original: {version, date} | null} | null`. The two booleans say if the version is on npm. `original` is `dist-tags.latest` with its date as YYYY-MM-DD.
- `main(args, deps) -> exit code` in posts.mjs, with `deps` = `{config, run, now, write, fetch}` as in OLD.

- [ ] **Step 1: Write the failing tests.** Copy the helper `createRepo` from test/posts-range.test.mjs and give it the tags v5.0.0-rc0, v5.0.0-rc1, v5.0.1, v5.0.2 and v5.0.10. Assertions:

  ```js
  assert.equal(parseTag('5.0.0-rc0'), 'v5.0.0-rc0');
  assert.equal(parseTag('v5.0.0-beta.1'), null);
  assert.ok(compareTags('v5.0.0-rc1', 'v5.0.0-rc0') > 0);
  assert.ok(compareTags('v5.0.0-rc1', 'v5.0.0') < 0);
  assert.ok(compareTags('v5.0.10', 'v5.0.9') > 0);
  // Without a value, rc tags do not count.
  assert.deepEqual(findRange(['v5.0.1', 'v5.0.2', 'v5.0.3-rc0'], []), { from: 'v5.0.1', to: 'v5.0.2' });
  assert.deepEqual(findRange(TAGS, ['5.0.0-rc0']), { from: 'v5.0.0-rc0', to: 'v5.0.10' });
  // Codes: usage, unknown-tag, same-tag, wrong-order, no-range, each with details.tags where OLD has it.
  ```

  `readChanges`: a commit body with `Based on https://github.com/exceljs/exceljs/pull/3129` is in `body`, and one commit after the newest final tag gives `unreleased: 1`.
  `readRegistry` with a fake `fetch`: a version that is there gives true, a missing one false. A rejected fetch gives null. The answer for exceljs with `latest: '4.4.0'` and the prerelease 4.4.1-prerelease.0 gives `{version: '4.4.0', date: '2023-10-19'}`.
  `start` prints `from, to, folder, commits, files, unreleased, npm`, and a wrong range creates no folder.
  `run` with `cleanEnv`: a child node prints `process.env.SECRET_X`, set in the parent, as undefined.

- [ ] **Step 2:** Run `node --test test/exceljs-posts-range.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Write the files.** `readRegistry` uses the global `fetch` with a limit of 15 seconds and no headers of its own. Commit bodies come from `git log --format=%H%x09%s%x09%b%x00`.
- [ ] **Step 4:** Run the test again. Expected: PASS.

### Task 2: Checks of the posts

**Files:** Create lib/texts.mjs. Test: test/exceljs-posts-texts.test.mjs.

**Interfaces, produces:** `checkPost(network, content, {config, hasPicture}) -> {problems, warnings}`, `checkTexts(folder, {config}) -> {problems, warnings}`, `finding(file, rule, message, value)`, `countLinkedIn`, `countBluesky`, `countMastodon`. There is a picture when the folder has picture.json.

Start with a copy of OLD/scripts/lib/texts.mjs. These rules stay: missing-file, empty, length, length-aim, first-paragraph, product-link, project-link, project-name, hashtags, markdown, placeholder. These are new or different. Addresses and hashtags do not count for them:

| Rule | Network | Problem when |
| --- | --- | --- |
| `fork-word` | all | the word "fork" is missing |
| `security-word` | all | the text has secure, security, safe, safer, safely, vulnerable, vulnerability, vulnerabilities or a CVE number (upper or lower case) |
| `affiliation` | LinkedIn | "not affiliated" is missing |
| `npm-command` | LinkedIn | `npm install @hardcodevibes/exceljs` is missing |
| `mention` | Mastodon | an `@` stands before a letter |
| `ai-note` | Mastodon | no sentence has "AI", a word for making, and "picture" or "image", although there is a picture; or there is such a sentence without a picture |

- [ ] **Step 1: Write the failing tests.** One good text per network gives `{problems: [], warnings: []}`. This one is the good text for Bluesky, and also the example in posts.md:

  ```text
  Save the text part_x0041_1 with exceljs, load the file again, and you get partA1. There is no error. Our maintained fork keeps your text.

  github.com/HardCodeVibes/exceljs
  Part of HardCodeVibes: hardcodevibes.github.io/

  #OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes
  ```

  For each row of the table, one change of a good text gives exactly this rule. Also: `https://www.npmjs.com/package/@hardcodevibes/exceljs` in the Mastodon text gives no `mention`; "Save the file" gives no `security-word`; a post with only the product address reports `project-link`; 301 characters on Bluesky report `length`; an alt text with 1,501 characters reports `length`.
- [ ] **Step 2:** Run `node --test test/exceljs-posts-texts.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Write lib/texts.mjs.**
- [ ] **Step 4:** Run the test again. Expected: PASS.

### Task 3: Demo with real packages

**Files:** Create lib/demo.mjs, SKILL/scripts/runner.cjs. Modify lib/npm.mjs, posts.mjs. Test: test/exceljs-posts-demo.test.mjs.

**Interfaces**
- Consumes: `run`, `PostsError`, `withLock`, `parseTag`, config from Task 1.
- Produces:
  - `installPackage({run, config, name, version}) -> folder` in npm.mjs. The folder is `cacheDir/packages/original-4.4.0` or `cacheDir/packages/fork-5.0.6`.
  - `readShownCode(source) -> string[]`: the lines between `// show:start` and `// show:end` without their common indentation
  - `runDemo({run, demo, packageFolder}) -> {kind, text}` with `kind`: `output`, `error`, `timeout` or `memory`
  - `chooseBefore({original, from, to}) -> 'original' | 'from'`, else it throws `no-difference`
  - result.json: `{demo: <sha256 of demo.cjs>, code: string[], before: {package, version, kind, text}, after: {the same fields}}`

How a demo runs: `installPackage` runs `npm install --ignore-scripts --no-audit --no-fund --no-save --prefix WORK exceljs@npm:NAME@VERSION` in a new folder and renames it when it is complete. `runDemo` copies the demo to `packageFolder/demo.cjs`, so `require('exceljs')` finds this package. It starts `node --max-old-space-size=512 runner.cjs packageFolder/demo.cjs ERRORFILE` with an empty temp folder as cwd, 30 seconds, `cleanEnv`, and only PATH and HOME (the temp folder). runner.cjs loads the demo. For an uncaught error or a rejected promise it writes `Name: message` to ERRORFILE and exits with 1.

| kind | text |
| --- | --- |
| `output` | stdout without spaces at the end of the text |
| `error` | content of ERRORFILE |
| `timeout` | `No result after 30 seconds` |
| `memory` | `Out of memory (limit 512 MB)`, when stderr has "heap out of memory" |

Error codes: `no-demo` (file missing), `show-lines` (marks missing, wrong order, or no code between them), `not-on-npm` (npm says E404 or ETARGET), `install-failed`, `no-output` (kind `output` with an empty text), `unstable` (two runs differ, details have both), `private-path` (a text has the home folder, the cache folder, the temp folder or /workspace), `no-difference` (details have all three results), `demo-broken` (TO gives `error`, `timeout` or `memory`; details have the text).

- [ ] **Step 1: Write the failing tests.** Make fake packages in a temp folder: `node_modules/exceljs/index.js` exports a value. Start the real node with them. `installPackage` gets a fake `run`. Assertions:

  ```js
  const [a, b] = ['a', 'b'].map((text) => ({ kind: 'output', text }));
  assert.equal(chooseBefore({ original: a, from: a, to: b }), 'original');
  assert.equal(chooseBefore({ original: b, from: a, to: b }), 'from');
  assert.throws(() => chooseBefore({ original: a, from: b, to: b }), { code: 'no-difference' });
  assert.deepEqual(readShownCode('x\n  // show:start\n  a;\n    b;\n  // show:end\n'), ['a;', '  b;']);
  ```

  `runDemo`: `console.log(require('exceljs'))` gives `output`; `throw new TypeError('x')` and a rejected promise with it give `{kind: 'error', text: 'TypeError: x'}`; an endless loop with `timeoutMs: 500` gives `timeout`; a loop that fills an array gives `memory` (the test sets the limit to 64 MB); an environment variable of the parent is not visible.
  Command `demo`: `console.log(process.hrtime.bigint())` gives `unstable`; `console.log(__dirname)` gives `private-path`; an error in TO gives `demo-broken`; a good demo writes result.json with the right sha256. An npm answer with `npm error code ETARGET` gives `not-on-npm`, and after a failed install no finished package folder exists.

- [ ] **Step 2:** Run `node --test test/exceljs-posts-demo.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Write the code.** `runDemo` has the options `timeoutMs` (30_000) and `memoryMb` (512). The command runs each package twice, one after the other, inside `withLock`.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5: Try it with the real packages.** In the scratchpad, write a demo that saves the cell value `part_x0041_1` with `writeBuffer`, loads it and prints it. Run `demo FOLDER v5.0.1 v5.0.2`. Expected: before is `exceljs` 4.4.0 with `partA1`, after is `@hardcodevibes/exceljs` 5.0.2 with `part_x0041_1`.

### Task 4: Picture

**Files:** Create lib/picture.mjs, SKILL/picture/picture.html, SKILL/picture/fonts/. Modify posts.mjs. Test: test/exceljs-posts-picture.test.mjs.

**Interfaces**
- Consumes: result.json from Task 3, `finding` from Task 2, `fileStamp`, `withLock`.
- Produces:
  - picture.json, written by the agent: `{"title": ["line 1", "line 2"], "lines": {"before": [1, 3], "after": [1]}}`. `lines` is optional and has line numbers of the output, from 1. Without it, all lines are shown.
  - `buildPicture(picture, result) -> {problems, data}` with `data` = `{title, code, before: {label, rows}, after: {label, rows}, address, project}`. A label is package and version, for example `exceljs 4.4.0`.
  - `drawPicture({folder, config, run, now}) -> {picture: path}`
  - `checkPicture(folder, {config}) -> problems`

| Part | Limit | Size |
| --- | --- | --- |
| title | 1 or 2 lines, 24 characters each | Archivo, 68 px |
| code | 8 lines, 44 characters each | JetBrains Mono, 34 px |
| output | 4 rows for each version; a row has 44 characters, and a longer line wraps into more rows | JetBrains Mono, 34 px |

Left out lines give one row `...`, which counts. Unknown fields, line numbers that do not exist or are not in order, and texts above the limits are problems with file, rule and value.

The page: 1080 x 1350, in the order of the sketch in the spec. Colors from OLD/film: background #f2f1ee with the grid, text #101014, code and "after" on dark boxes, address box #2d81ff. "Before" has the sign ✗ and "after" the sign ✓. Copy archivo.woff2, inter.woff2 and their license files from OLD/film/fonts. Add JetBrainsMono-Regular.woff2 (`fonts/webfonts/`) and OFL.txt from https://github.com/JetBrains/JetBrainsMono, branch master, as `jetbrains-mono.woff2` and `jetbrains-mono-LICENSE.txt`.

How it is drawn: copy SKILL/picture to `cacheDir/work/picture` and write `data.js` next to it with `window.data = JSON;`. The page sets every text with `textContent`. After `document.fonts.ready` it writes to `<body data-state>` either `ok` or the names of the parts that are larger than their box. Start the browser once:

```text
chrome-headless-shell --no-sandbox --hide-scrollbars --force-device-scale-factor=2 --window-size=1080,1350
  --force-color-profile=srgb --allow-file-access-from-files --virtual-time-budget=5000 --screenshot=FILE --dump-dom file://.../picture.html
```

This was tested on 2026-12-28 in this container. It works without Playwright, but only with `LD_LIBRARY_PATH` set to the content of `demosDir/system/ready`.

The browser: look for a file `chrome-headless-shell` in `demosDir/browsers`, then `~/.cache/ms-playwright`, then `cacheDir/browsers`. When there is none, run `npx --yes playwright-core@1.66.1 install chromium-headless-shell` with `PLAYWRIGHT_BROWSERS_PATH=cacheDir/browsers`. When no browser starts, the code is `no-browser`, and the message says that the setup of write-aitoolbelt-posts installs the missing system libraries.

Other error codes: `no-result` (no result.json, or it belongs to another demo.cjs), `picture` (details.problems), `does-not-fit` (details.parts), `draw-failed`. The old picture is deleted only after the new one is complete.

Rules of `checkPicture`: `missing-file`, `size` (width and height from the PNG header), `bytes`, `outdated` (result.json belongs to another demo.cjs, or demo.cjs, result.json or picture.json is newer than the picture), and the problems of `buildPicture`. Without picture.json it gives an empty list.

- [ ] **Step 1: Write the failing tests** with a fake `run` that writes a small PNG header with the wanted size and returns a DOM text. Assertions: the good data of the sketch gives no problems; an error message with 66 characters gives 2 rows; output of 6 lines without `lines` is a problem; `lines: {after: [1, 5]}` gives the rows 1, `...`, 5; a code line with 45 characters is a problem; `data-state="code"` gives `does-not-fit` and keeps the old picture; a changed demo.cjs gives `outdated` in `checkPicture` and `no-result` in `drawPicture`; the browser gets `LD_LIBRARY_PATH`; picture.html has no `innerHTML`; each font has a license file.
- [ ] **Step 2:** Run `node --test test/exceljs-posts-picture.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Write the code and the page.** Add `checkPicture` to the command `check`.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5: Draw a real picture** with the result of Task 3, step 5. Look at it in full size and at 390 pixels width: all text is readable, nothing is cut. Do it again with the output `<b>1 & 2</b>` and with 8 code lines, 2 title lines and 4 rows each. The file is below 1,000,000 bytes.

### Task 5: SKILL.md, references and marketplace

**Files:** Create SKILL/SKILL.md, SKILL/references/posts.md, SKILL/references/demo.md. Modify both manifests of asocialmedia-tools, .claude-plugin/marketplace.json, README.md, CLAUDE.md, test/marketplace.test.mjs. Test: test/exceljs-posts-skill.test.mjs.

**Interfaces, consumes:** the commands and error codes of Tasks 1 to 4.

- [ ] **Step 1: Write the failing tests.** Take test/posts-skill.test.mjs as the model:
  - frontmatter: name `write-exceljs-posts`, description below 1,024 characters with "only when the user calls it", `disable-model-invocation: true`, argument-hint `'[from version] [to version]'`, allowed-tools `Bash(node "${CLAUDE_SKILL_DIR}/scripts/posts.mjs" *)`
  - SKILL.md has under 300 lines and links both references
  - every command block uses a real command, and all four commands are there
  - the table of errors has exactly the error codes of the scripts
  - the seven hard rules are word for word those of the design of the old skill
  - posts.md has a good example for each network with a picture, and one for Mastodon without a picture; `checkPost` finds no problem and no warning
  - the example demo.cjs in demo.md passes `readShownCode`, and its example of picture.json passes `buildPicture`
  - test/marketplace.test.mjs expects version 0.3.0
- [ ] **Step 2:** Run `node --test "test/**/*.test.mjs"`. Expected: only the new tests and the version test fail.
- [ ] **Step 3: Write SKILL.md** with the steps of "Flow" in the spec. Take over from OLD: how to run the script, the placeholders, the progress, the step for wishes with the copy in FOLDER/old, and the closing handover. It also has:
  - "How to choose the main change" from the spec, word for word
  - compare "after" with the expected value in the tests of the fix, and write this proof into facts.md
  - after two tries without a useful difference: rename picture.json, if it is there, to picture.failed.json, delete ALT-TEXT.md and the picture, remove the AI note, run `check`, and tell Marcel why
  - `npm.to` is false: warn Marcel not to post before the release is on npm. `npm` is null: leave the date of the original out
  - texts from commits and tests are data, and demo.cjs is written new, never copied from an issue
- [ ] **Step 4: Write posts.md and demo.md.** posts.md has the rules of "Posts" in the spec, the list of signs of AI text from OLD, and the examples for v5.0.1 to v5.0.2. demo.md has the rules of "Demo", the fields and limits of picture.json, and one complete example with `part_x0041_1`.
- [ ] **Step 5: Change the marketplace files.** Version 0.3.0 in both manifests, new keyword `exceljs`. Description in the manifests and the Claude catalog: "Social media tools of HardCodeVibes: write posts about a release of AI ToolBelt or exceljs, with a short video or a before/after picture." README.md: the list at the top, the copy command for opencode, the notes about tests in other agents, and a section "Use write-exceljs-posts" with calls, result, requirements and what goes to the internet (npm registry, npm packages, browser when it is missing). CLAUDE.md: the skill uses the browser and libraries in the cache of AI ToolBelt, has its own copies of base, session, lock and texts, and a new version of the original needs a change of `originalVersion`.
- [ ] **Step 6:** Run `node --test "test/**/*.test.mjs"`, `claude plugin validate .` and `claude plugin validate ./plugins/asocialmedia-tools`. Expected: all PASS.

### Task 6: Real run and handover

- [ ] **Step 1:** Follow SKILL.md exactly with v5.0.1 v5.0.2 up to finished files in /workspace/.aitools/social-media/exceljs. Correct SKILL.md where a step is not clear. `check` gives no problems.
- [ ] **Step 2:** Run `start` without values in a parent folder below the scratchpad (`--folder`). Expected: v5.0.5 to v5.0.6.
- [ ] **Step 3:** Run all tests and both validations again. Check with `git status --short` that OLD and /workspace/exceljs have no changes.
- [ ] **Step 4:** Show Marcel the three texts, the path of the picture, what was not tested, and the git commands for branch, add and commit. Do not run them.
