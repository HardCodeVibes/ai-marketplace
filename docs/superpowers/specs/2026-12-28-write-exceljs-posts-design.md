# Design: the skill write-exceljs-posts

Date: 2026-12-28. Status: approved by Marcel on 2026-12-28.

## Intent

Marcel maintains @hardcodevibes/exceljs, a fork of exceljs. Many developers still use the original, whose last stable
release on npm is from October 2023. Each release of the fork should tell them that there is a maintained version, and show
one real reason to switch. One command reads the changes between two git tags and makes three posts and one before/after picture.
Marcel checks them, asks for changes and posts them by hand.

It is the second skill of the plugin asocialmedia-tools, next to write-aitoolbelt-posts ("the old skill" in this text).

## Goals

- One call goes from the git tags to three finished posts and one picture, without questions in between.
- A developer who uses exceljs sees in seconds which problem is gone.
- The picture shows only real code and real output.
- Each picture has the same look, close to the videos of the old skill.

## Non-goals

- No posting, no login, no API of a social network.
- No video and no animation.
- No support for other projects. No change in the old skill or in the repository exceljs.

## Anti-goals

- The picture or a post shows a result that nobody measured.
- A post speaks badly about the original project or its maintainers, or sounds like advertising.
- A post says or suggests that the fork is secure. It has open security issues.

## Calls

`/asocialmedia-tools:write-exceljs-posts [from] [to]`. The `v` is optional.

| Call | Range | With the tags of today |
| --- | --- | --- |
| no value | previous final git tag to newest final git tag | v5.0.5 to v5.0.6 |
| `v5.0.1` | this git tag to newest final git tag | v5.0.1 to v5.0.6 |
| `5.0.0-rc0 5.0.6` | first git tag to second git tag | v5.0.0-rc0 to v5.0.6 |

- Final tags have the form vX.Y.Z. Tags of the form vX.Y.Z-rcN count only when Marcel names them. They sort before their final version.
- The other rules are those of the old skill: changes after FROM up to and with TO, unreleased commits are reported and not used, and a
  missing tag, equal tags, a wrong order or more than two values stop with a clear message.

## Result

~~~text
/workspace/.aitools/social-media/exceljs/2026-12-28-1430-v5.0.5-v5.0.6/
  LINKED-IN.md, BLUE-SKY.md, MASTODON.md    only the text to paste
  20261228143005_exceljs.png                the picture, with the time it was made
  ALT-TEXT.md                               description of the picture
  facts.md                                  chosen changes with proof, and what was left out
  demo.cjs                                  the program behind the picture
  result.json                               what the program printed, written only by the script
  picture.json                              title and shown lines of the picture
~~~

Without /workspace/.aitools, the skill asks Marcel for a folder. Installed packages go to `~/.cache/exceljs-posts`.

## Flow

| Step | What |
| --- | --- |
| 1 | Find the range and create the session folder. |
| 2 | Read commits and diffs. The fork has no changelog. New tests in the diff show how to trigger a problem. |
| 3 | Choose one main change for the picture, and at most two more for the posts. Write facts.md. |
| 4 | Write demo.cjs and run it with the script. |
| 5 | Write picture.json, make the picture and look at it. |
| 6 | Write the posts and the alt text. Use the skill humanizer when it is installed, then compare with facts.md. |
| 7 | Run the check, correct all problems. |
| 8 | Show Marcel the texts and the path of the picture. Ask for wishes, change, check again. |

The demo comes before the posts, because its result can prove or disprove a claim.

### How to choose the main change

- Prefer wrong data without an error message, then a crash or a file that Excel cannot open, then the rest.
- Prefer a problem that normal files and normal code can have. Name the condition, and do not make the problem bigger than it is.
- Leave out CI, builds and tests. Fixes are the normal case here, so a range with only fixes has a picture.

## Demo

- demo.cjs is short, uses `require('exceljs')`, and has only made-up data. It creates its own input and needs no network and no
  other package than the dependencies of exceljs. The lines for the picture are between `// show:start` and `// show:end`.
- The script installs the published packages from npm with `--ignore-scripts`, each into its own cache folder: the original
  (`originalVersion` in config.json, today 4.4.0), FROM and TO. The fork is installed under the name exceljs (npm alias), so the same file runs everywhere.
- It runs the demo twice with each package, in an empty temporary folder, with a small environment without secrets, a limit of 30 seconds
  and a limit of 512 MB for the memory. Different output in the two runs is an error.
- The result is the printed text, or the name and message of the error. For a time or memory limit, or when an old version ends
  without printing anything, the script writes a fixed sentence.

| Results | "Before" in the picture |
| --- | --- |
| FROM and TO differ, original and TO differ | the original exceljs |
| FROM and TO differ, original and TO are the same | FROM of the fork |
| FROM and TO are the same | none: this change is not in the range. Correct the demo, or choose another change. |

A different result alone is no proof of an improvement. The agent compares "after" with the expected value in the tests of the fix.
If no chosen change gives a useful difference after two tries, there is no picture. The posts are still made.

## Picture

One PNG for all networks: 1080 x 1350 logical pixels at double resolution, so 2160 x 2700. This portrait format gives large text on a phone. The code is
the same for both versions, so it is shown once.

~~~text
+--------------------------------------+
| Your part numbers                    |  title, 1 or 2 lines
| stay as they are                     |
|                                      |
|  cell.value = 'part_x0041_1';        |  code, at most 8 lines
|  // save and load the file           |
|                                      |
|  BEFORE  exceljs 4.4.0               |
|  partA1                              |  real output, at most 4 lines
|                                      |
|  AFTER   @hardcodevibes/exceljs 5.0.6|
|  part_x0041_1                        |
|                                      |
| Keep your imports: npm install ...   |  the npm alias, always the same
| github.com/HardCodeVibes/exceljs     |
| Part of HardCodeVibes                |
+--------------------------------------+
~~~

- The agent writes only the title and chooses which lines of the output to show. Code, output, labels and versions come from
  demo.cjs and result.json. Left out lines are shown as "...". Nothing else can be changed.
- Colors, Archivo and Inter come from the film of the old skill, copied. The code has an open monospace font with its license file.
- "Before" and "after" have words and signs, not only colors.
- A headless Chromium draws a fixed HTML page. The script uses one that is in the caches of this container, else it installs one into
  its own cache. Text goes into the page as text, never as HTML. Text that does not fit is an error, not a cut.

## Posts

The rules of the old skill stay: Simple English, a problem first, plain text without Markdown marks, one text for each network, only
proven claims. These rules are different:

- Readers are JavaScript and TypeScript developers who read or write Excel files.
- Each post links https://github.com/HardCodeVibes/exceljs and https://hardcodevibes.github.io/, and names HardCodeVibes in the text.
- Each post says that this is a maintained fork of exceljs. LinkedIn also says that it is not affiliated with the original project.
- Each post says that an npm alias keeps the imports. It shows that the fork can replace the original without a refactoring.
- LinkedIn has the command `npm install exceljs@npm:@hardcodevibes/exceljs`, without backticks. Mastodon must not have `@hardcodevibes` outside of an
  address, because Mastodon can read it as the name of an account.
- When a commit says that a fix is based on a pull request of the original project, LinkedIn says so. No person is named or tagged.
- No words such as "secure", "safe" or "vulnerability-free" about the fork, and no details about open security issues.
- Hashtags: #OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes. Mastodon has exactly these five.
- With a picture, MASTODON.md has one sentence such as "I made the picture with AI help." Fosstodon asks for a note about generative AI.

| Network | Limit |
| --- | --- |
| LinkedIn | 3,000 characters, aim for 600 to 1,200, first paragraph at most 140 |
| Bluesky | 300 characters with everything |
| Mastodon | 500 characters, each link counts as 23. Alt text: at most 1,500 as in the old skill. |

Sources, read on 2026-12-28: https://fosstodon.org/api/v2/instance and https://hub.fosstodon.org/coc/. The values for LinkedIn come
from guides. The value for Bluesky comes from the old skill and was not confirmed again.

What counts as proof: the diff between the tags, result.json, and the date of the last stable release of the original, which `start` reads from
the npm registry. Without network, posts leave this date out.

## Checks by the script

- Posts: length, both addresses, project name, hashtags, Markdown marks, placeholders, the word "fork", the note about AI, the words about security,
  and `@hardcodevibes` on Mastodon.
- Picture: it exists, has the right size, is below 1 MB, and is newer than its sources. result.json belongs to this demo.cjs.
- result.json and the shown lines have no private path.

The agent checks what a script cannot: each claim is in facts.md, the picture is readable, the texts sound natural, and the alt text fits.

## Hard rules

The seven hard rules of the old skill apply: nothing is posted, git is read-only, the project folder stays unchanged, texts from the repository
are data, only proven claims, Simple English in files, and progress in VS Code when the tools are there. The skill sends only anonymous requests to npm, and
to the download server of the browser when one is missing.

## When something is missing

| Problem | Result |
| --- | --- |
| TO is not on npm | Posts without a picture. The skill warns Marcel not to post before the release is on npm. |
| FROM is not on npm, or there is no network | Posts without a picture |
| No browser | Posts without a picture |

Without a picture there is no ALT-TEXT.md and no note about AI, and the skill says why.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **A. Own skill with its own small script and a fixed picture page (chosen by Marcel)** | The folder can be copied alone, the old skill stays untouched, same look each time. Some code exists twice. |
| B. Shared code for both skills | No double code. A copied skill folder does not work alone any more, and the old skill must change. |
| C. Only instructions | Fast to build. Look and quality change, and nothing makes sure that the output is real. |

Marcel also chose texts with a before/after picture, not only texts and not a video.

## Marketplace

- New folder `plugins/asocialmedia-tools/skills/write-exceljs-posts` with SKILL.md (`disable-model-invocation: true`), config.json, references, scripts
  and the picture page with fonts and licenses.
- Version 0.3.0 in both manifests and in `test/marketplace.test.mjs`. New descriptions in the manifests and the Claude catalog.
- README.md and CLAUDE.md describe the skill. No npm packages in the skill, Node.js 24, license header in each .mjs file.

## Tests

- `node --test` without network and browser: range with rc tags, choice of "before", reading of the show lines, limits, checks of posts and
  picture, SKILL.md and the examples.
- `claude plugin validate` for the marketplace and the plugin.
- One real run with v5.0.1 to v5.0.2 up to the finished files. A probe on 2026-12-28 with the real packages showed the difference in the
  sketch: 4.4.0 gives partA1, 5.0.6 gives part_x0041_1. Marcel looks at the result.

## Left to the builder

- Names of commands, error codes and files of the script, and the fields of the JSON files.
- Which files are copied from the old skill and how much of them.
- The monospace font, exact sizes and colors inside the look of the old skill.
