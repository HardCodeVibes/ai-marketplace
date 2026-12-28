# write-aitoolbelt-posts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the plugin asocialmedia-tools with the skill write-aitoolbelt-posts: three posts and one silent video from the changes between two git tags of AI ToolBelt.

**Architecture:** SKILL.md guides the agent, which chooses the changes and writes the texts and a storyboard. A Node.js script finds the range, records demo scenes in a cached copy of vscode-aitoolbelt, renders the film and checks all files. Node computes the timeline, and one HTML page only draws the film at a given moment.

**Tech Stack:** Node.js 24 (ES modules, node:test), git, playwright-core and ffmpeg from the cached copy of AI ToolBelt, ImageMagick, Claude Code plugin format.

**Spec:** docs/superpowers/specs/2026-12-28-write-aitoolbelt-posts-design.md

All paths are relative to /workspace/ai-marketplace. SKILL means plugins/asocialmedia-tools/skills/write-aitoolbelt-posts, and lib means SKILL/scripts/lib. SAMPLE means ~/.cache/aitoolbelt-video, the source of the sample video. CACHE means ~/.cache/aitoolbelt-posts.

## Global Constraints

- **No git writes.** Do not run add, commit, switch, branch, tag, fetch, pull, push, stash or config. This plan has no commit steps. The last task gives Marcel the commands. The only exception: tests may create their own repository in a temp folder.
- Change nothing in /workspace/vscode-aitoolbelt, and install nothing there. Work only in CACHE.
- The skill has no package.json and no npm packages of its own. Node.js 24.
- Tests: `node --test "test/**/*.test.mjs"` from the repository root. They use no network, no browser and no ffmpeg.
- Every text is in Simple English: short sentences, common words, active voice, no idioms.
- Every .mjs and .ts file starts with these lines:
  `// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>`,
  `// Licensed under the MIT License. See LICENSE in the project root for details.`,
  `// SPDX-License-Identifier: MIT`
- Programs run without a shell (execFile or spawn).
- Fix only problems that can happen with realistic data. Write rare cases down as limits.
- Video: 45 to 60 seconds, 1920 x 1080, 30 frames per second, H.264, yuv420p, no audio track, faststart, at most 90 MB.
- Hashtags: `#OpenSource`, `#VSCode`, `#ClaudeCode`, `#VibeCoding`, `#HardCodeVibes`.
- Addresses: `https://hardcodevibes.github.io/vscode-aitoolbelt/` and `https://hardcodevibes.github.io/`.

## Review Focus

1. A post has only the address of AI ToolBelt. It starts with the address of HardCodeVibes, so a simple search finds both. The check must report the missing one. (Task 2)
2. There are tags such as v1.10.0, or v1.2.3-beta: v1.10.0 is newer than v1.9.0, and the beta tag does not count. (Task 1)
3. A clip shows waiting time that the scene cut out, or a moment after the end of the recording: the check names the scene and the time. (Task 4)
4. The recorder of a later AI ToolBelt looks different: a clear stop with file and place, never a recording in low quality. (Task 3)
5. Marcel wants a shorter text and the new render fails: the old VIDEO.mp4 is still there. (Task 4)

## Files

| File | Responsibility |
| --- | --- |
| SKILL/SKILL.md | The flow and the hard rules |
| SKILL/references/posts.md, storyboard.md, recordings.md | How to write posts, how to write a storyboard, how to add a scene |
| SKILL/config.json | Folders, addresses, hashtags, limits |
| SKILL/scripts/posts.mjs | Command line: reads arguments, prints one JSON object |
| lib/base.mjs | PostsError, run |
| lib/range.mjs | Git tags, range, changes |
| lib/session.mjs | Session folder |
| lib/texts.mjs | Checks of the posts |
| lib/recorder.mjs | Copy of AI ToolBelt, changes to its recorder, recordings |
| lib/storyboard.mjs | Checks of the storyboard, timeline |
| lib/tools.mjs | Finds and installs programs |
| lib/video.mjs | Render, sheet of pictures, check of the video |
| SKILL/recorder/run.ts | Is copied into the copy of AI ToolBelt and records scenes there |
| SKILL/film/film.html, film.js, pictures.js, fonts/, icon.png | Draws the film |
| plugins/asocialmedia-tools/.claude-plugin/plugin.json, plugins/asocialmedia-tools/plugin.json | Manifests |
| test/posts-*.test.mjs | Tests |

The commands of posts.mjs. Success prints `{"ok": true, ...}`, an error prints `{"ok": false, "code", "message", "details"}` and exits with 1:

| Command | Result |
| --- | --- |
| `start [FROM] [TO] [--folder PATH]` | Range, changes and the new session folder |
| `setup TAG` | Copy, tools and recorder are ready |
| `record TAG SCENE...` | One recording and one sheet of pictures per scene |
| `stills FOLDER [--at 1,2.5]` | Sheet of the film without a full render |
| `render FOLDER` | VIDEO.mp4 and a sheet of the finished video |
| `check FOLDER` | Problems and warnings of all files |

---

### Task 1: Range and session folder

**Files:** Create SKILL/config.json, lib/base.mjs, lib/range.mjs, lib/session.mjs, SKILL/scripts/posts.mjs. Test: test/posts-range.test.mjs.

**Interfaces, produces:**
- config.json:

  ```json
  {
    "repoDir": "/workspace/vscode-aitoolbelt",
    "aitoolsDir": "/workspace/.aitools",
    "sessionPath": "social-media/vscode-aitoolbelt",
    "cacheDir": "~/.cache/aitoolbelt-posts",
    "oldestVideoTag": "v1.1.0",
    "productUrl": "https://hardcodevibes.github.io/vscode-aitoolbelt/",
    "projectUrl": "https://hardcodevibes.github.io/",
    "projectName": "HardCodeVibes",
    "hashtags": ["#OpenSource", "#VSCode", "#ClaudeCode", "#VibeCoding", "#HardCodeVibes"]
  }
  ```

- `class PostsError extends Error { code: string; details?: object }` and `run(file, args, {cwd, env, timeoutMs}) -> Promise<{code, stdout, stderr}>` in base.mjs
- `parseTag(text) -> string | null`: "1.1.0" and "v1.1.0" give "v1.1.0", everything else null
- `compareTags(a, b) -> number`
- `findRange(tags: string[], args: string[]) -> {from, to}` (pure)
- `readChanges({run, repoDir, from, to}) -> {commits: [{sha, subject}], changelog: string, files: string[], newScenes: string[], unreleased: number}`. changelog has the sections of CHANGELOG.md at the second tag that are newer than the first tag. newScenes has the ids of the files added in scripts/demos/scenes. unreleased is the number of commits after the newest tag.
- `createSession({config, from, to, now, folder}) -> string`: path of the new folder

- [ ] **Step 1: Write the failing tests.** The repository for readChanges is made in a temp folder.
  - findRange with v1.4.0, v1.4.1, v1.5.0: no value gives v1.4.1 and v1.5.0; "1.4.0" gives v1.4.0 and v1.5.0; "v1.4.0", "1.4.1" gives v1.4.0 and v1.4.1.
  - v1.10.0 is newer than v1.9.0. "v1.2.3-beta" and "test" are ignored.
  - Errors: "unknown-tag" with details.tags for "1.9.9"; "same-tag"; "wrong-order" for "1.5.0", "1.4.0"; "usage" for three values and for "abc"; "no-range" when there are fewer than two tags and no value.
  - readChanges: the commit of the first tag is not in the list, the commit of the second one is. The changelog has two sections when the range has two versions. A commit after the newest tag gives unreleased 1 and is not in commits.
  - createSession: 2026-12-28 14:30 local time gives `<aitoolsDir>/social-media/vscode-aitoolbelt/2026-12-28-1430-v1.4.1-v1.5.0`. When this folder exists, the new one ends with "-2".
  - createSession without aitoolsDir throws "no-folder" and creates nothing. With folder, it creates the session folder below that path.
- [ ] **Step 2: Run the tests.** Expected: FAIL, the modules are missing.
- [ ] **Step 3: Implement the modules and the command `start`.** Git commands: `tag --list`, `log --format`, `show TAG:CHANGELOG.md`, `diff --name-only` and `diff --diff-filter=A --name-only`. start also returns `videoPossible`: false when the second tag is older than oldestVideoTag.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Try it.** `node SKILL/scripts/posts.mjs start --folder <scratch folder>` prints from "v1.4.1", to "v1.5.0", newScenes with "api-agent" and unreleased 0.

### Task 2: Checks of the posts

**Files:** Create lib/texts.mjs. Change SKILL/scripts/posts.mjs (command check). Test: test/posts-texts.test.mjs.

**Interfaces, produces:**
- `countLinkedIn(text)`, `countBluesky(text)`, `countMastodon(text) -> number`. Bluesky and Mastodon count graphemes (Intl.Segmenter), LinkedIn counts UTF-16 units. Mastodon counts each http(s) address as 23.
- `checkPost(network: "linkedin" | "bluesky" | "mastodon", text, {config, hasVideo}) -> {problems: Finding[], warnings: Finding[]}` with `Finding = {file, rule, message, value?}`
- `checkTexts(folder, {config}) -> {problems, warnings}` reads the files. hasVideo is true when storyboard.json exists.

| Rule | Problem when |
| --- | --- |
| missing-file, empty | A post is missing or empty. ALT-TEXT.md is missing or empty while there is a storyboard. |
| length | More than 3,000 (LinkedIn), 300 (Bluesky), 500 (Mastodon) |
| product-link | The address of AI ToolBelt is missing. Only Bluesky may leave out `https://`. |
| project-link | hardcodevibes.github.io is not there without /vscode-aitoolbelt behind it. Same rule for `https://`. |
| project-name | "HardCodeVibes" is missing in the text outside of hashtags and addresses |
| hashtags | One of the five is missing. Mastodon: any other hashtag is there, too. |
| markdown | `**`, `__`, a backtick, `](` or a heading such as `## New` |
| placeholder | TODO, TBD, `{{` or `<...>` |
| ai-note | Mastodon with a video: no sentence has both "video" and "AI" (not counting "AI ToolBelt"). Without a video: such a sentence is there. |

Warnings: LinkedIn outside of 600 to 1,200 characters, and a first paragraph of LinkedIn with more than 140 characters.

- [ ] **Step 1: Write the failing tests.** One good text for each network, then one changed text for each rule of the table. Also:
  - A text with only the address of AI ToolBelt gives project-link. This is Review Focus 1.
  - A Mastodon text with two long addresses counts 46 for both.
  - "👩‍💻" counts as 1 for Bluesky.
  - A line that starts with "#OpenSource" is no heading.
  - "I made the video with AI help." is a good note. "The video shows AI ToolBelt." is not.
  - "hardcodevibes.github.io" without https:// is fine for Bluesky and a problem for Mastodon.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement texts.mjs and the command `check` for texts.** check exits with 0 and lists the problems. Only a missing folder is an error.
- [ ] **Step 4: Run the tests.** Expected: PASS.

### Task 3: Recordings

**Files:** Create lib/recorder.mjs, lib/tools.mjs, SKILL/recorder/run.ts. Change posts.mjs (setup, record). Test: test/posts-recorder.test.mjs, test/fixtures/recorder/record.ts.txt and stage.ts.txt (the files of v1.5.0).

**Interfaces, consumes:** run, PostsError, compareTags, config. **Produces:**
- `patchText(file, text, patches: [{find, replace}]) -> string`: each find must be there exactly once, else PostsError "recorder-changed" with details {file, find}
- `PATCHES: {"scripts/demos/lib/record.ts": [...], "scripts/demos/lib/stage.ts": [...]}`
- `prepareCopy({run, config, tag}) -> string`: path CACHE/repo/TAG
- `recordScenes({run, config, tag, ids}) -> [{id, folder, seconds, cuts, sheet, reused}]`
- `findPrograms({run, config}) -> {ffmpeg, ffprobe, chromium, montage, env}`, where env has LD_LIBRARY_PATH
- `makeSheet({programs, pictures: [{file, label}], target})` calls montage: 4 columns, 480 pixels wide, with the time as label
- A recording is CACHE/recordings/TAG/ID/rec.json: `{window: {width, height}, end, cuts: [{from, to}], frames: [{file, at}], events: [{t, type: "move", from, to, ms} | {t, type: "click", x, y}], hash}`. All times are milliseconds.

The changes of PATCHES come from the diff between v1.5.0 and SAMPLE/repo for these two files, with these decisions:
- Take: output folder from the environment variable POSTS_OUT, device scale factor 2 (browser argument and context), JPEG with quality 96 and at most 1920 x 1080, file ending jpg, hidden pointer (opacity:0), the list events with moves, clicks and drags, writing rec.json.
- Add: window from scene.window in rec.json.
- Leave out: marks, DEMO_SHORT and the time zone.

- [ ] **Step 1: Write the failing tests**
  - patchText changes a text once. It throws "recorder-changed" when find is missing and when it is there twice. This is Review Focus 4.
  - Both fixtures accept all PATCHES. The result has `deviceScaleFactor: 2`, `POSTS_OUT`, `quality: 96` and three places with `this.events.push`.
  - prepareCopy with a fake run: the order is git archive, tar, npm ci, node esbuild.mjs. The working folder of npm is always inside CACHE. A second call with the file ready.json runs nothing. After a failed npm ci there is no ready.json, and the next call starts again.
  - prepareCopy with v1.0.1 throws "tag-too-old".
  - recordScenes: the same hash uses the old recording. A changed scene file or fixture gives a new one. An unknown id throws "unknown-scene" with details.scenes.
  - A scene that fails throws "recording-failed" with the end of the output and the path of error.png. Recordings that are finished stay.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Implement recorder.mjs and run.ts.** Model of run.ts: SAMPLE/repo/scripts/demos/video.ts. The hash is SHA-256 of the scene file, scripts/demos/fixtures, scripts/demos/fake, scripts/demos/lib and run.ts. Scenes are recorded one after the other, because the recorder uses one short folder.
- [ ] **Step 4: Implement tools.mjs.** `npm run demos:setup` in the copy installs Chromium, ffmpeg and the libraries into ~/.cache/aitoolbelt-demos. If montage is not in PATH, download the Debian packages of imagemagick with apt-get and unpack them with dpkg-deb into CACHE/magick, as installSystem in scripts/demos/lib/tools.ts does it. Outside of a Linux container with missing tools: PostsError "no-tools" with the list.
- [ ] **Step 5: Run the tests.** Expected: PASS.
- [ ] **Step 6: Try it.** `setup v1.5.0`, then `record v1.5.0 api-agent`. The frames are 1920 x 1080. Look at the sheet: the page with the suggestion and the page with the run request are readable. `git -C /workspace/vscode-aitoolbelt status --short` is the same as before.
- [ ] **Step 7: Try the install of ImageMagick.** Run setup with a PATH that has no montage. The sheet looks the same.

### Task 4: Storyboard and film

**Files:** Create lib/storyboard.mjs, lib/video.mjs, SKILL/film/*. Change posts.mjs (stills, render, check). Test: test/posts-storyboard.test.mjs, test/posts-video.test.mjs, test/fixtures/storyboard.json.

**Interfaces, consumes:** rec.json, findPrograms and makeSheet of Task 3, Finding of Task 2. **Produces:**
- `checkStoryboard(storyboard, recordings: Map<id, rec>) -> Finding[]`. file is "storyboard.json", and message starts with the place, for example "scenes[3].parts[0].to".
- `buildFilm(storyboard, recordings) -> {seconds, scenes: [{...scene, start, seconds}]}`. Camera and captions of a clip get the time in the film. The film page only reads this.
- `renderVideo({folder, config, programs, workers})`, `renderStills({folder, times, ...}) -> path`
- `checkProbe(probe, {fastStart, bytes}) -> Finding[]`, `isFastStart(file) -> boolean` (the box moov comes before mdat)
- In the page: `window.film.load(data) -> Promise` and `window.film.renderAt(seconds) -> Promise`

storyboard.json. Times in parts, camera and captions are seconds in the recording. x and y are places in the window of the recording:

```json
{
  "tag": "v1.5.0",
  "scenes": [
    { "type": "hook", "seconds": 4, "background": "blue",
      "messages": [{ "side": "left", "text": "Does our checkout still work?", "at": 0 }] },
    { "type": "logo", "seconds": 3, "text": "AI agents, safely at work in your VS Code." },
    { "type": "card", "seconds": 4, "background": "orange", "title": ["Read it", "first."],
      "text": "Your agent suggests. You decide.", "picture": "checklist" },
    { "type": "clip", "recording": "api-agent", "label": "API tools",
      "parts": [{ "from": 1.2, "to": 6, "speed": 1.5 }],
      "camera": [{ "at": 1.2, "x": 480, "y": 270, "zoom": 1 }],
      "captions": [{ "at": 1.2, "text": "Ask in plain words." }] },
    { "type": "end", "seconds": 5, "text": "Free and open source.", "replayed": true }
  ]
}
```

Fixed values:
- Colors by name: blue #2d81ff (white text), orange #ff5c39, yellow #ffd23f, green #00d68f, purple #9b72ff (all with text #101014), black #101014 (text #f2f1ee). The light ground is #f2f1ee with the grid of the sample. A clip has the color of the card before it.
- Pictures by name, from `icons` in SAMPLE/film/film.html: lock, designs, board, checklist, chart, form, tools. Add two new ones in the same style: api, chat. `{"svg": "<rect .../>"}` is also allowed, with the view box 0 0 540 540 and only the elements rect, circle, path and g.
- The end card always shows "Part of HardCodeVibes" and `hardcodevibes.github.io/vscode-aitoolbelt`. With replayed, it shows "The agent dialog is replayed and shortened. VS Code and AI ToolBelt are real."
- Movement, window, pointer, click rings and transitions are as in SAMPLE/film/film.html. Leave out its scenes live and wall.

- [ ] **Step 1: Write the failing tests for storyboard.mjs.** The fixture is a good storyboard of about 50 seconds with a small made-up recording.
  - The good one has no findings. buildFilm gives seconds as the sum of all scenes, and a clip lasts the sum of (to - from) / speed.
  - A caption at 6 in the second of two parts gets the right time in the film. A caption between two parts starts with the next part.
  - Findings: total under 45 or over 60 seconds; the first scene is no hook; the last scene is no end; not two or three clips; unknown type, color, picture or recording; an own SVG with script or an address.
  - Findings for Review Focus 3: a part after the end of the recording; a part that touches a cut, with the times of the cut.
  - A text is too short on the screen: less than 1.5 seconds, or less than 0.4 seconds per word. This is true for cards, captions, and the last message of a hook.
  - A caption over 34 characters, a card title over 14 characters in one line or over two lines: these do not fit into the picture.
- [ ] **Step 2: Write the failing tests for video.mjs**
  - checkProbe accepts the ffprobe output of a good video. It reports each single difference: 61 seconds, 44 seconds, 1280 x 720, 25 frames, hevc, yuv444p, an audio track, no faststart, 91 MB. A difference of 0.1 seconds at both ends of the length is fine.
  - renderVideo with a fake browser and a fake ffmpeg that fails: the old VIDEO.mp4 has the same content as before. This is Review Focus 5.
- [ ] **Step 3: Run the tests.** Expected: FAIL.
- [ ] **Step 4: Implement storyboard.mjs.**
- [ ] **Step 5: Build the film page** from SAMPLE/film/film.html. Split it: film.js has scenes and movement, pictures.js the pictures. All texts and times come from the data. Copy archivo.woff2, inter.woff2 and their license files from website/fonts, and images/icon-512.png as icon.png, from the copy of v1.5.0. Put user text into the page with textContent, never as HTML.
- [ ] **Step 6: Implement video.mjs.** Several browsers render blocks of 45 frames into CACHE/work, at most 10 and at most CPUs minus 2. ffmpeg: `-framerate 30 -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -an -movflags +faststart` into VIDEO.new.mp4, then rename. If Chromium does not start, install Firefox with the command line of playwright-core and use it. If that fails too: PostsError "no-browser". Delete the frames after a good render.
- [ ] **Step 7: Add the storyboard and video checks to the command `check`.** If there is a storyboard but no VIDEO.mp4, it is a problem.
- [ ] **Step 8: Run the tests.** Expected: PASS.
- [ ] **Step 9: Try it.** Write a storyboard for api-agent into a scratch folder. Run stills, render and check. Look at the sheet: texts are complete, the zoom shows the right place, the pointer is on the buttons. `check` has no problem for the video.
- [ ] **Step 10: Try Firefox** for stills with the environment variable POSTS_BROWSER=firefox. If it needs system libraries that are not there, write this as a limit into references/recordings.md and tell Marcel.

### Task 5: Instructions for the agent

**Files:** Create SKILL/SKILL.md, SKILL/references/posts.md, storyboard.md, recordings.md. Test: test/posts-skill.test.mjs.

**Interfaces, consumes:** all commands and error codes of Tasks 1 to 4.

Frontmatter of SKILL.md: name `write-aitoolbelt-posts`; a description that says what it does and that only the user starts it; `disable-model-invocation: true`; `argument-hint: '[from version] [to version]'`; `allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/posts.mjs" *)`.

- [ ] **Step 1: Write the failing tests** in the style of test/skill.test.mjs
  - The frontmatter has the values above. SKILL.md has under 300 lines and links the three references.
  - Every command block uses a command that posts.mjs knows, and every command is there.
  - SKILL.md has the seven hard rules of the spec with the same bold titles, in the same order. The rule Progress is word for word from the spec.
  - Every code of a PostsError in the scripts has a row in the table of errors.
  - The example in storyboard.md passes checkStoryboard with a recording that fits.
  - The two example posts for each network in posts.md pass checkPost.
- [ ] **Step 2: Run the tests.** Expected: FAIL.
- [ ] **Step 3: Write the files**
  - SKILL.md: arguments, the seven hard rules, the 10 steps of the spec with one progress task for each big part, the task "waiting" before the question for wishes in step 9, closing the progress with a short handover, "How to choose changes" word for word, how to start again after a wish (text only: posts and check; text in the video: storyboard, stills, render; other changes: new recording), errors. For fix-only ranges, and when videoPossible is false: no storyboard, no alt text, no AI note.
  - It also says: use the skill humanizer when it is in the list of skills, with the audience and the limits. Then compare each claim, address and hashtag with facts.md, and run check again.
  - posts.md: rules and table of the spec, typical signs of AI text (three-part lists, "not only, but also", dashes everywhere, "excited to announce", "game changer", "seamless", questions as a hook in every post, one-line closers), and the examples.
  - storyboard.md: the format, all names of colors and pictures, how to find times and places with the sheet of a recording, a plan for 50 seconds.
  - recordings.md: how a scene works (Stage: click, moveTo, type, press, command, webview, hold, cut), where to write a new one in the copy, only made-up data, how to offer it to Marcel.
- [ ] **Step 4: Run the tests.** Expected: PASS.

### Task 6: Marketplace and documents

**Files:** Create both manifests of the plugin. Change .claude-plugin/marketplace.json, .agents/plugins/marketplace.json, README.md, CLAUDE.md, test/marketplace.test.mjs.

- [ ] **Step 1: Change test/marketplace.test.mjs.** The names are `['exceljs-tools', 'asocialmedia-tools']` in both catalogs. The path of a source belongs to the plugin of the entry. Each plugin has two manifests with the same name, version 0.1.0, author and license. No JSON file has an email address.
- [ ] **Step 2: Run the test.** Expected: FAIL.
- [ ] **Step 3: Write the manifests and entries.** Description: "Social media tools of HardCodeVibes: write posts and record a short video about a release of AI ToolBelt." Keywords: social-media, linkedin, bluesky, mastodon, vscode-aitoolbelt.
- [ ] **Step 4: Change README.md and CLAUDE.md.** README: both plugins at the start, install and copy commands for both, a section with the three calls, the result folder, the needs (Linux container for the video, about 2 GB for the cache: measure the real size), and what is sent to the internet: only downloads of tools, never a post. CLAUDE.md: the validate command for the new plugin, and that film and recorder depend on scripts/demos of vscode-aitoolbelt.
- [ ] **Step 5: Run all checks.** `node --test "test/**/*.test.mjs"`, `claude plugin validate .`, and validate for both plugin folders. Expected: all pass.

### Task 7: Real runs

- [ ] **Step 1: Range with one feature.** Follow SKILL.md from the start without values (v1.4.1 to v1.5.0). Result: all seven files in the session folder below /workspace/.aitools, and check has no problems. These are real files for Marcel, so do not delete them.
- [ ] **Step 2: Range with only a fix.** A fresh subagent gets only SKILL.md and the values "1.4.0 1.4.1", with a scratch folder. Expected: three posts, no video, no AI note, no wrong claims. Correct SKILL.md where the subagent had to guess.
- [ ] **Step 3: Wish after the run.** Change one caption in the storyboard, then stills, render and check. No new recording runs.
- [ ] **Step 4: Check the video as a viewer.** Look at the sheet with one picture per second: every text is readable at 400 pixels width, and there are no private paths, names or tokens.
- [ ] **Step 5: Check the folders.** `git status --short` of vscode-aitoolbelt is the same as before the work. ai-marketplace has only the planned files.
- [ ] **Step 6: Review of the whole work** by a fresh reviewer, against the spec and this plan. Fix realistic problems, then run all tests again.
- [ ] **Step 7: Give Marcel** the three texts, the path of the video, what was not tested, the limits, and the git commands for the commit.
