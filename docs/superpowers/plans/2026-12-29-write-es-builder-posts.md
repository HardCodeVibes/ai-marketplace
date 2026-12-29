# write-es-builder-posts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the skill write-es-builder-posts to the plugin asocialmedia-tools: three posts and one silent video from the changes between two git tags of EmuStation Builder.

**Architecture:** SKILL.md guides the agent, which chooses the changes and writes the texts and storyboard.json. A Node.js script finds the range, sorts the changed files by how they reach people, records scenes with the newest recorder of es-builder in a cached copy of the release, draws the film with Chromium, adds the credits and checks all files. Film and scripts start as copies of the old skill.

**Tech Stack:** Node.js 24 (ES modules, node:test), git, bash, ffmpeg, chrome-headless-shell, Claude Code plugin format.

**Spec:** docs/superpowers/specs/2026-12-29-write-es-builder-posts-design.md. It builds on 2026-12-28-write-aitoolbelt-posts-design.md in the same folder. Read both.

All paths are relative to /workspace/ai-marketplace. OLD means plugins/asocialmedia-tools/skills/write-aitoolbelt-posts. SKILL means plugins/asocialmedia-tools/skills/write-es-builder-posts, and lib means SKILL/scripts/lib. MODEL means ~/.cache/es-builder-announcement-film (only for the look). ESB means /workspace/es-builder.

## Global Constraints

- **No git writes.** Do not run add, commit, switch, branch, tag, fetch, pull, push, stash or config. This plan has no commit steps. The last task gives Marcel the commands. Only tests may create their own repository in a temp folder.
- Change nothing in OLD, in write-exceljs-posts and in ESB. SKILL imports nothing from OLD: its folder must work when it is copied alone.
- No package.json and no npm packages in the skill. Node.js 24.
- Tests: `node --test "test/**/*.test.mjs"` from the repository root. They use no network, no browser and no ffmpeg.
- Every text is in Simple English: short sentences, common words, active voice, no idioms.
- Every .mjs file starts with the three license lines of CLAUDE.md. The .sh file has the same lines with `#`.
- Programs run without a shell (`run` of base.mjs). `bash FILE` is fine.
- Only anonymous GET requests to GitHub. No token.
- Fix only problems that can happen with realistic data. Write rare cases down as limits.
- Tags: `webui-vX.Y.Z`. Oldest TO for a video: `webui-v1.1.0`.
- Video: 30 to 60 seconds, 1920 x 1080, 30 frames per second, H.264, yuv420p, no audio, faststart, at most 90,000,000 bytes, name `<YYYYMMDDhhmmss>_es-builder.mp4`.
- Hashtags: `#OpenSource`, `#RaspberryPi`, `#RetroGaming`, `#VibeCoding`, `#HardCodeVibes`.
- Addresses in posts: `https://hardcodevibes.github.io/es-builder/` and `https://hardcodevibes.github.io/`. Addresses in the video: `kloubi-l.ink/es-builder` and `kloubi-l.ink/hardcodevibes`.
- Files for Marcel must be below /workspace.

## Review Focus

1. The release on GitHub is not ready yet, or GitHub does not answer: `start` still works and says `no-release`, `no-file` or `unknown`. (Task 1)
2. A new scene of the agent does not say which works it shows: no render, never a video with missing credits. (Tasks 3 and 4)
3. es-builder changed its recorder: `recorder-changed` with file and text, never a soft recording. (Task 3)
4. A range without news: `check --no-news` is clean with only facts.md, but forgotten posts in a normal session are a problem. (Task 2)
5. Another release was recorded before: the recording of this release shows its own version and pages, not old ones from the cache. (Task 3)

## Files

| File | Responsibility |
| --- | --- |
| SKILL/SKILL.md | The flow, the hard rules, the errors |
| SKILL/references/posts.md, recordings.md, storyboard.md | How to write posts, scenes and the storyboard |
| SKILL/config.json | Folders, addresses, hashtags, limits, works, scenes |
| SKILL/recorder/setup.sh | Installs the tools of the recorder |
| SKILL/scripts/posts.mjs | Command line: reads arguments, prints one JSON object |
| lib/base.mjs, lock.mjs, session.mjs | Copies from OLD |
| lib/range.mjs | Tags, range, changes, groups of files |
| lib/release.mjs | State of the GitHub release |
| lib/texts.mjs | Checks of the posts and the alt text |
| lib/tools.mjs | Finds and installs programs, draws sheets |
| lib/recorder.mjs | Copy of the release, changes to the recorder, recordings |
| lib/credits.mjs | Works, end card notes, credits in facts.md |
| lib/storyboard.mjs | Checks of the storyboard, timeline of the film |
| lib/video.mjs | Stills, render, checks of the video |
| SKILL/film/ | film.html, film.js, pictures.js, icon.svg, fonts/ with licenses |
| test/es-builder-posts-range, -texts, -recorder, -storyboard, -video, -skill (.test.mjs) | Tests |
| test/fixtures/es-builder-release.json | Answer of the GitHub API for webui-v1.2.1, only the fields that release.mjs reads |

Commands of posts.mjs. Success prints `{"ok": true, ...}`, an error prints `{"ok": false, "code", "message", "details"}` and exits with 1:

| Command | Result |
| --- | --- |
| `start [FROM] [TO] [--folder PATH]` | Range, changes, release state and the new session folder |
| `setup TO` | The copy, the tools and the names of the scenes |
| `record TO SCENE...` | Recordings with a sheet for each one |
| `stills FOLDER [--at 1,2.5]` | Sheet of single moments |
| `render FOLDER` | The video, and the credits in facts.md |
| `check FOLDER [--no-news]` | Problems and warnings of all files |

---

### Task 1: Range, groups of files and release state

**Files:** Create SKILL/config.json, SKILL/scripts/posts.mjs, lib/base.mjs, lib/lock.mjs, lib/session.mjs, lib/range.mjs, lib/release.mjs, test/fixtures/es-builder-release.json. Test: test/es-builder-posts-range.test.mjs.

**Interfaces, produces:**

- config.json. Later tasks read these names:

  ```json
  {
    "repoDir": "/workspace/es-builder",
    "aitoolsDir": "/workspace/.aitools",
    "sessionPath": "social-media/es-builder",
    "cacheDir": "~/.cache/es-builder-posts",
    "demosDir": "~/.cache/es-builder-demos",
    "releaseApi": "https://api.github.com/repos/HardCodeVibes/es-builder/releases/tags/",
    "oldestVideoTag": "webui-v1.1.0",
    "productUrl": "https://hardcodevibes.github.io/es-builder/",
    "projectUrl": "https://hardcodevibes.github.io/",
    "projectName": "HardCodeVibes",
    "videoLinks": { "product": "kloubi-l.ink/es-builder", "project": "kloubi-l.ink/hardcodevibes" },
    "hashtags": ["#OpenSource", "#RaspberryPi", "#RetroGaming", "#VibeCoding", "#HardCodeVibes"],
    "posts": {
      "linkedin": { "max": 3000, "aimMin": 600, "aimMax": 1200, "firstParagraph": 140 },
      "bluesky": { "max": 300 },
      "mastodon": { "max": 500, "linkLength": 23 },
      "altText": { "max": 1500 }
    },
    "works": {
      "epicnoir": { "title": "EpicNoir", "kind": "theme", "author": "c64-dev and Chicuelo", "license": "CC BY-NC-SA 4.0", "url": "https://github.com/c64-dev/es-theme-epicnoir", "changed": "backgrounds changed" },
      "nova": { "title": "Nova the Squirrel", "kind": "game", "author": "NovaSquirrel", "license": "GPL-3.0 or later, graphics CC BY-NC-SA 4.0", "url": "https://github.com/NovaSquirrel/NovaTheSquirrel" },
      "thwaite": { "title": "Thwaite", "kind": "game", "author": "Damian Yerrick", "license": "GPL-3.0 or later", "url": "https://github.com/pinobatch/thwaite-nes" },
      "libbet": { "title": "Libbet and the Magic Floor", "kind": "game", "author": "Damian Yerrick", "license": "zlib", "url": "https://github.com/pinobatch/libbet" }
    },
    "scenes": {
      "tv": { "density": 1, "isGame": true, "works": ["epicnoir", "nova", "thwaite"], "replayed": [] },
      "overview": { "density": 2, "isGame": true, "works": ["epicnoir", "nova", "thwaite"], "replayed": [] },
      "upload": { "density": 2, "works": ["thwaite", "libbet"], "replayed": [] },
      "games": { "density": 2, "works": ["thwaite", "libbet"], "replayed": ["The start of the game"] },
      "usb": { "density": 2, "works": ["thwaite", "libbet"], "replayed": ["The USB stick"] },
      "controllers": { "density": 2, "works": [], "replayed": ["Bluetooth"] },
      "hotspot": { "density": 2, "works": [], "replayed": ["Wi-Fi"] },
      "build": { "density": 2, "works": [], "replayed": ["The build"] }
    },
    "blockedScenes": ["update"]
  }
  ```

- range.mjs, from OLD without the changelog:
  - `parseTag(text) -> 'webui-vX.Y.Z' | null`: accepts `webui-v1.2.0`, `v1.2.0`, `1.2.0`. Tags in the list count only in the full form.
  - `shortTag(tag) -> 'vX.Y.Z'`, `compareTags(a, b)`, `findRange(tags, args) -> {from, to}`, `readTags({run, repoDir})`
  - `groupOf(path) -> 'update' | 'image' | 'vm' | 'project'`
  - `readChanges({run, repoDir, from, to}) -> {commits, groups: {update, image, vm, project}, newSpecs, newScenes, unreleased}`. `newScenes` are new files `scripts/demos/scenes/*.mjs` or `*.sh`, names without the ending.
- release.mjs: `readRelease({config, tag, fetch}) -> {state: 'ready' | 'no-release' | 'no-file' | 'unknown', url, reason}`. It never throws. `reason` is a sentence, only for `unknown`.
- posts.mjs: `main(args, deps = {}) -> Promise<exitCode>` as in OLD, with `deps.fetch` in addition. `start` gives `{from, to, tags, videoPossible, folder, release, ...changes}`.
- session.mjs: `createSession` as in OLD. `start` calls it with short tags, so the folder ends with `-v1.0.0-v1.1.0`.

- [ ] **Step 1: Write the failing tests.** Copy the structure of test/posts-range.test.mjs (temp git repository). Names and assertions:

  ```js
  test('all three forms name the same tag', () => {
    for (const text of ['webui-v1.2.0', 'v1.2.0', '1.2.0']) assert.equal(parseTag(text), 'webui-v1.2.0');
    for (const text of ['webui-1.2.0', 'v1.2', 'webui-v1.2.0-rc1', '']) assert.equal(parseTag(text), null);
  });
  test('other tags do not count', () => {
    const tags = ['v9.0.0', 'webui-v1.10.0', 'webui-v1.9.0', 'webui-v1.2.0'];
    assert.deepEqual(findRange(tags, []), { from: 'webui-v1.9.0', to: 'webui-v1.10.0' });
  });
  test('each file has the group that says how it reaches people', () => {
    const expected = {
      'webui/internal/web/server.go': 'update',
      'webui/internal/web/server_test.go': 'project',
      'webui/internal/names/testdata/a.txt': 'project',
      'package/etc/a.conf': 'update',
      'package/base-packages/rpi4.list': 'project',
      'builder/lib/package.sh': 'update',
      'builder/lib/image.sh': 'image',
      'provision/common/base-20-retropie.sh': 'image',
      'provision/rpi4/modules.list': 'image',
      'provision/vm/modules.list': 'vm',
      'overlay/boot-template/emulationstation.txt.example': 'image',
      'controllers/templates/ds4-bt.xml': 'image',
      'build.sh': 'image',
      'build.conf.example': 'image',
      'README.md': 'project',
      'scripts/demos/play.mjs': 'project',
      'test/bats/priv.bats': 'project',
    };
    for (const [path, group] of Object.entries(expected)) assert.equal(groupOf(path), group, path);
  });
  ```

  Also, each as its own test:
  - `readRelease` with the fixture gives `ready`. Without the asset `emustation-rpi4-1.2.1.esu` or with its `state` not `uploaded`: `no-file`. Status 404: `no-release`. Status 403, a rejected fetch, or text that is no JSON: `unknown` with a reason.
  - The request has no `Authorization` header and its URL is `releaseApi` + the tag.
  - `start` in the temp repository gives the groups, `newSpecs`, `newScenes` and `unreleased`, and creates the folder with short tags.
  - TO `webui-v1.0.0` gives `videoPossible: false`.
  - The errors `unknown-tag`, `same-tag`, `wrong-order`, `no-range`, `usage` and `no-folder`, as in OLD. No folder is created after an error.

- [ ] **Step 2:** Run `node --test test/es-builder-posts-range.test.mjs`. Expected: FAIL, the modules do not exist.
- [ ] **Step 3: Implement.** Copy base, lock and session without changes. A request has a time limit of 10 seconds (`AbortSignal.timeout`).
- [ ] **Step 4:** Run the test file again. Expected: PASS.

### Task 2: Checks of the posts

**Files:** Create lib/texts.mjs. Modify SKILL/scripts/posts.mjs (command `check`). Test: test/es-builder-posts-texts.test.mjs.

**Interfaces:**

- Consumes: config.json, `main`.
- Produces: `checkPost(network, content, {config, hasVideo}) -> {problems, warnings}`, `checkTexts(folder, {config, noNews = false}) -> {problems, warnings}`, `finding(file, rule, message, value)`, as in OLD.

- [ ] **Step 1: Write the failing tests.** Take the cases of test/posts-texts.test.mjs with the new addresses and hashtags, and add:

  ```js
  const noGames = (text) => checkPost('linkedin', text, { config, hasVideo: true })
    .warnings.some(({ rule }) => rule === 'no-games');
  test('warns when a post does not say that games are not included', () => {
    assert.equal(noGames(post('A new page for controllers.')), true);
    assert.equal(noGames(post('There are no games in the image.')), false);
    assert.equal(noGames(post('Bring your own games.')), false);
    assert.equal(noGames(post('No games included.')), false);
  });
  ```

  `post(text)` adds both addresses, the word HardCodeVibes and the hashtags. Also:
  - The same warning for Mastodon, never for Bluesky.
  - `check --no-news` with only facts.md: no problems. With a post, storyboard.json or a video in the folder: the problem `not-expected` with the name of the file. Without facts.md: `missing-file`.
  - `check` without the option in a folder with only facts.md: three times `missing-file`.
  - The three posts of the examples in references/posts.md are checked in Task 6, not here.

- [ ] **Step 2:** Run `node --test test/es-builder-posts-texts.test.mjs`. Expected: FAIL, texts.mjs does not exist.
- [ ] **Step 3: Implement.** Copy from OLD. The AI note ignores no product name any more (that rule was only for "AI ToolBelt").
- [ ] **Step 4:** Run the test file again. Expected: PASS.

### Task 3: Copy of the release and recordings

**Files:** Create lib/recorder.mjs, lib/tools.mjs, SKILL/recorder/setup.sh. Modify SKILL/scripts/posts.mjs (commands `setup`, `record`). Test: test/es-builder-posts-recorder.test.mjs.

**Interfaces:**

- Consumes: `compareTags`, `parseTag`, `shortTag`, config `scenes`, `works`, `blockedScenes`.
- Produces:
  - `PATCHES`: object from file to a list of `{find, replace}`. `patchText(file, text, patches, version) -> text` throws `recorder-changed` with `{file, find}` when a text is not there exactly once. `VERSION` in `replace` becomes X.Y.Z.
  - `copyFolder(config, tag)`: `CACHE/repo/TAG`. `prepareCopy({run, config, tag}) -> copy`.
  - `listScenes(copy, config) -> names`, without blocked scenes.
  - `readSceneInfo(copy, id, config) -> {density, isGame, works, replayed}`.
  - `recordScenes({run, config, tag, ids}) -> [{id, seconds, window, sheet, reused, works, replayed}]`. It writes `CACHE/recordings/TAG/ID/rec.json`: `{window, end, cuts: [], events: [], frames: [{file, at}], hash, isGame, works, replayed}`, times in milliseconds.
  - tools.mjs: `findPrograms({config}) -> {ffmpeg, ffprobe, chromium, playwright, env}` or the error `no-tools`; `installPrograms({run, config, copy})`; `openBrowser(programs, options)`; `makeSheet({programs, pictures, target})`, which draws labels and pictures in 4 columns with Chromium.

PATCHES, checked on 2026-12-29 against HEAD of es-builder, each `find` is there exactly once:

```js
  // scripts/demos/play.mjs
  { find: "scale: 1280 / 1088,",
    replace: "scale: 2," },
  // scripts/demos/scenes/overview.mjs
  { find: "newPage({ viewport: { width: WIDTH, height: HEIGHT } })",
    replace: "newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 })" },
  // scripts/demos/scenes/overview.mjs
  { find: "scale: 1.25,",
    replace: "scale: 2.5," },
  // scripts/demos/scenes/overview.mjs
  { find: "`[e][3:v]overlay=${WEB.x}:${WEB.y}:shortest=1[f]`",
    replace: "`[e][3:v]overlay=${2 * WEB.x}:${2 * WEB.y}:shortest=1[f]`" },
  // scripts/demos/scenes/overview.mjs
  { find: "`[f][4:v]overlay=${TV.x}:${TV.y}:eof_action=repeat[g]`",
    replace: "`[4:v]scale=${2 * TV.width}:${2 * TV.height}:flags=lanczos[tv]`,\n    `[f][tv]overlay=${2 * TV.x}:${2 * TV.y}:eof_action=repeat[g]`" },
  // scripts/demos/lib/webui.sh
  { find: "main.version=1.2.1\"",
    replace: "main.version=VERSION\"" },
  // scripts/demos/lib/webui.sh
  { find: "printf '1.2.0\\n' >\"$b/state/version\"",
    replace: "printf 'VERSION\\n' >\"$b/state/version\"" },
  // scripts/demos/record.sh
  { find: "  encode_all \"$work/raw.mp4\" \"$1\" \"$POSTER\"\n",
    replace: "  :\n" },
```

The last one leaves out the small GIF and MP4 files, which would have a size limit. The raw video stays in `demosDir/work/ID/raw.mp4`.

- [ ] **Step 1: Write the failing tests.** The fake recorder files are made in the test from the `find` texts. No file of es-builder is copied into this repository, because it has another license.
  - `patchText`: replaces each text, puts in the version, and throws `recorder-changed` for a missing and for a double text.
  - `the recorder in /workspace/es-builder fits`: applies PATCHES to the real files. It is skipped when that folder does not exist.
  - `prepareCopy` in a temp repository: web UI files come from TO, `scripts/demos` from HEAD, also when TO has no such folder or an older one with a file that HEAD does not have (this file is gone).
  - `prepareCopy` a second time keeps a scene that the agent added. After a new commit in `scripts/demos` of the repository it updates the recorder and still keeps the added scene.
  - An older tag than `oldestVideoTag`: `tag-too-old`.
  - `readSceneInfo`: a known, unchanged scene comes from config.json. A new or changed scene needs this line in its file, else the error `no-credits` with the name of the file:

    ```js
    // credits: {"works": ["thwaite"], "replayed": []}
    ```

    An unknown work, a missing field or broken JSON is also `no-credits`. Empty lists are fine.
  - `recordScenes` with a fake `run`: the call is `bash COPY/scripts/demos/record.sh ID` with `DEMOS_CACHE` = demosDir. A second call does not record again. A change in the scene or in `scripts/demos/lib` records again. A failure gives `recording-failed` with the output and keeps the old recording. `update` and unknown names give `unknown-scene`.
  - The window is the size of the raw video divided by `density`: 2176 x 1360 gives 1088 x 680.
- [ ] **Step 2:** Run `node --test test/es-builder-posts-recorder.test.mjs`. Expected: FAIL, recorder.mjs does not exist.
- [ ] **Step 3: Implement.**
  - `git archive` writes a tar file into the cache, then `tar -x` unpacks it. No pipe, because programs run without a shell.
  - `ready.json` in the copy has the tag, the hash of PATCHES, the commit of `scripts/demos` and a hash for each original scene.
  - The frames come from ffmpeg with 30 pictures per second (`-q:v 2`) in a new folder. It replaces the old one only at the end.
  - setup.sh gets the copy and demosDir as arguments, sets `DEMOS_ROOT` and `DEMOS_CACHE`, reads `scripts/demos/lib/tools.sh` and calls `tools_install`. Time limit 60 minutes.
  - `findPrograms`: programs are in `demosDir/sys/usr/bin`. The library paths are the same as in `tools_env` of tools.sh. All stamps in `demosDir/stamps` must be there: packages, browser, games, bundle, theme, fceumm, emulationstation.
- [ ] **Step 4:** Run the test file again. Expected: PASS.
- [ ] **Step 5: Try it for real.** Run `node SKILL/scripts/posts.mjs setup v1.1.0`, then `record v1.1.0 tv upload`. Look at both sheets. Expected: sharp text, a game in normal speed, "2 games were added.". `git -C ESB status --short` prints the same as before.

### Task 4: Storyboard and credits

**Files:** Create lib/storyboard.mjs, lib/credits.mjs. Test: test/es-builder-posts-storyboard.test.mjs.

**Interfaces:**

- Consumes: rec.json of Task 3, `parseTag`, `finding`.
- Produces:
  - `STORYBOARD`, `MIN_SECONDS = 30`, `MAX_SECONDS = 60`, `PICTURES`, `checkStoryboard(storyboard, recordings) -> findings`, `buildFilm(storyboard, recordings, config) -> {seconds, scenes}` as in OLD. The end scene of the film gets `notes` and `links`.
  - `collectCredits(recordings, config) -> {works, replayed}`, each name once, in the order of config.json.
  - `endNotes(credits) -> string[]` and `creditsMarkdown(credits) -> string`.
  - `writeCredits(folder, markdown)`: puts the text between `<!-- credits:start -->` and `<!-- credits:end -->` in facts.md, or adds this block at the end. `hasCredits(folder, markdown) -> boolean`.

Differences to the storyboard of OLD:

| Rule | Value |
| --- | --- |
| Order | hook, logo, clip with the recording `tv`, then the changes, end |
| Changes | 1 to 3 cards, 1 to 3 clips after the TV clip, each clip after a card |
| `speed` | exactly 1 for a recording with `isGame` |
| `end` | only `seconds` (at least 6) and `text`. There is no `replayed` and no field for credits. |
| Colors | the old ones and `red`: background `#e5484d`, text `#ffffff`. The TV clip is red. |
| Pictures | the old ones and `tv`, `phone`, `gamepad`. Their shapes are in MODEL/storyboard.json. |

- [ ] **Step 1: Write the failing tests.** Take the cases of test/posts-storyboard.test.mjs that still apply, and add one test for each row above, and:

  ```js
  test('the end card names everything that is seen', () => {
    const recordings = new Map([['tv', rec(config.scenes.tv)], ['controllers', rec(config.scenes.controllers)]]);
    assert.deepEqual(endNotes(collectCredits(recordings, config)), [
      'Recorded on a computer, not on a Raspberry Pi. Waiting times are cut. Replayed: Bluetooth.',
      'Theme: EpicNoir by c64-dev and Chicuelo, backgrounds changed.',
      'Games: Nova the Squirrel by NovaSquirrel, Thwaite by Damian Yerrick.',
      'This video: CC BY-NC-SA 4.0, creativecommons.org/licenses/by-nc-sa/4.0. The games keep their own licenses.',
    ]);
  });
  ```

  `rec(info)` is a small recording with the fields of rec.json. Also:
  - Without replayed parts, the first line ends after "Waiting times are cut."
  - `creditsMarkdown` has the license and the link of each work, and the sentence "Do not use the video for paid ads."
  - `writeCredits` two times gives one block, and keeps the other text of facts.md.
- [ ] **Step 2:** Run `node --test test/es-builder-posts-storyboard.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Start from OLD's storyboard.mjs.
- [ ] **Step 4:** Run the test file again. Expected: PASS.

### Task 5: Film, stills and video

**Files:** Create SKILL/film/ (film.html, film.js, pictures.js, icon.svg from ESB/website/icon.svg, fonts/ from OLD with licenses), lib/video.mjs. Modify SKILL/scripts/posts.mjs (commands `stills`, `render`, `check`). Test: test/es-builder-posts-video.test.mjs.

**Interfaces:**

- Consumes: `buildFilm`, `checkStoryboard`, `writeCredits`, `hasCredits`, `findPrograms`, `openBrowser`, `makeSheet`.
- Produces: `renderStills`, `renderVideo -> {video, seconds, bytes, sheet}`, `checkProbe`, `isFastStart`, `checkVideo`, with the signatures of OLD.

Differences to the film of OLD (the layout values are in MODEL/film/film.html):

- Name "EMUSTATION BUILDER": two lines on the logo, one line at the end. icon.svg instead of icon.png.
- `film.js` reads the links from `scene.links` and the small print from `scene.notes`. Neither is written in film.js.
- No drawn pointer and no click rings, because the recordings have them.
- The small print starts at 29 pixels and may shrink to 24. If it still does not end 20 pixels above the lower edge, `load` throws and the command gives `credits-too-long`.
- No Firefox and no ImageMagick.

- [ ] **Step 1: Write the failing tests.** Take the cases of test/posts-video.test.mjs that still apply (fake browser, fake ffmpeg), and add:
  - `render` writes the credits into facts.md. `check` gives `credits` when facts.md has no credits or old ones.
  - 29.8 seconds is a problem, 30 seconds is fine, 60.2 is a problem.
  - An error `credits-too-long` of the page becomes the code `credits-too-long`, and the old video stays.
  - `film.js` and `film.html` have no "TOOLBELT", no "kloubi-l.ink" and no "icon.png".
- [ ] **Step 2:** Run `node --test test/es-builder-posts-video.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `render` calls `writeCredits` after the video is complete.
- [ ] **Step 4:** Run the test file again. Expected: PASS.
- [ ] **Step 5: Look at it.** Make a small storyboard in a folder of the scratchpad with the two recordings of Task 3, run `stills` and look at the sheet. Expected: the look of MODEL, no text over another text, all credits readable.

### Task 6: SKILL.md, references and marketplace

**Files:** Create SKILL/SKILL.md, SKILL/references/posts.md, recordings.md, storyboard.md. Modify README.md, CLAUDE.md, .claude-plugin/marketplace.json, both manifests of the plugin, test/marketplace.test.mjs. Test: test/es-builder-posts-skill.test.mjs.

**Interfaces:** Consumes all commands and error codes.

- [ ] **Step 1: Write the failing tests.** Take test/posts-skill.test.mjs as the model:
  - The frontmatter has `name: write-es-builder-posts`, `disable-model-invocation: true`, `argument-hint: '[from version] [to version]'` and `allowed-tools: Bash(node "${CLAUDE_SKILL_DIR}/scripts/posts.mjs" *)`. SKILL.md has fewer than 500 lines.
  - SKILL.md names every command, and every error code that the code can throw is in its table of errors.
  - The example posts in references/posts.md pass `checkPost` without problems and warnings. There is one set with a video and one Mastodon post for a fix.
  - The example storyboard in references/storyboard.md passes `checkStoryboard` with recordings of the needed length.
  - No file of SKILL names `vscode-aitoolbelt`, "AI ToolBelt" or "exceljs".
  - test/marketplace.test.mjs expects version 0.4.0.
- [ ] **Step 2:** Run `node --test test/es-builder-posts-skill.test.mjs test/marketplace.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write SKILL.md** with the steps, hard rules, wishes and "When the video fails" of OLD, changed by these points of the spec:
  - Reading a release: diff and new specs, no changelog, the groups as a hint, "update" or "new image" for each change in facts.md.
  - The three kinds of releases. Without news: write facts.md, run `check FOLDER --no-news`, name a larger range from `tags`.
  - `release`: with any state but `ready`, tell Marcel at the end to look at the release before he posts.
  - The questions at the end: did he test the new things on a real Raspberry Pi, and does he have wishes.
  - The first `setup` can take up to an hour.
- [ ] **Step 4: Write the references.**
  - posts.md: the rules of the spec for posts, short points with "•", and the signs of AI text of OLD. Examples for webui-v1.0.0 to webui-v1.1.0, proven by its diff.
  - recordings.md: the scenes of config.json with one sentence each, how to write a scene in the copy (`export const path`, `prepare`, `play(stage)` with `click`, `type`, `wait`, `cut`, `poster`), the credits line, only the free games, and how to offer a scene to Marcel.
  - storyboard.md: the fields and limits, and one full example. Times come from the sheet, because these recordings have no list of clicks.
- [ ] **Step 5: Marketplace.** Version 0.4.0 in `.claude-plugin/plugin.json` and `plugin.json`. Descriptions name EmuStation Builder. README.md: the plugin has three skills, the copy command for opencode, "not tested in Codex and opencode". CLAUDE.md: the recorder is `scripts/demos` of es-builder, what to check when it changes, and that a bug in shared code must be checked in three copies.
- [ ] **Step 6:** Run `node --test "test/**/*.test.mjs"`, `claude plugin validate .` and `claude plugin validate ./plugins/asocialmedia-tools`. Expected: all tests pass, both validations pass.

### Task 7: Real runs

- [ ] **Step 1: A range with news.** Follow SKILL.md with `1.0.0 1.1.0`, as an agent would do it, with the skill humanizer. Expected: a session folder below /workspace/.aitools/social-media/es-builder, `check` with no problems, and a sheet of the finished video where each text fits its picture.
- [ ] **Step 2: A range without news.** Follow SKILL.md without values (webui-v1.2.0 to webui-v1.2.1). Expected: only facts.md with the reason, and `check FOLDER --no-news` with no problems.
- [ ] **Step 3: One wish.** Change one caption of step 1, then `render` and `check`. Expected: no new recording, one video in the folder, no problems.
- [ ] **Step 4: Correct the skill** where a step was unclear or wrong, each code fix with a test that failed first.
- [ ] **Step 5: Last checks.** All commands of Task 6, step 6. `git status --short` shows no change in OLD and write-exceljs-posts, and ESB is unchanged. No program of the recorder still runs (`pgrep -af "Xvfb|esweb|es-session"`).
- [ ] **Step 6: Report to Marcel** in German: the result of both runs with their paths, what was not tested (Codex, opencode, a computer without the cache), and the git commands for the commit.
