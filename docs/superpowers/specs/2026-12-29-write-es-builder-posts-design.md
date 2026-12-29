# Design: the skill write-es-builder-posts

Date: 2026-12-29. Status: approved by Marcel on 2026-12-29.

## Intent

Marcel releases EmuStation Builder (repository es-builder) and wants to announce each release on LinkedIn, Bluesky and Mastodon without the
handwork of the first announcement on 2026-12-28. Hardly anybody knows the project yet, so each video first shows
what it is. One command reads the changes between two git tags and makes three posts and one short silent video. Marcel checks
them, asks for changes and posts them by hand.

It is the third skill of the plugin asocialmedia-tools. "The old skill" in this text is write-aitoolbelt-posts.
Its design (`2026-12-28-write-aitoolbelt-posts-design.md`) also applies here, except where this text says something else.

## Goals

- One call goes from the git tags to three finished posts and one MP4 file, without questions in between.
- Somebody who does not know EmuStation Builder understands the video and each post.
- Each post says how a person gets the new things: with an update in the web UI, or with a new image.
- Each video has the same look as the first announcement.

## Non-goals

- No posting, no login, no API of a social network.
- No posts about changes that have no release tag, and none about the website, the wiki or the recordings.
- No change in the repository es-builder and in the other two skills.

## Anti-goals

- A post promises an update for something that needs a new image.
- A text or a picture suggests that games are included, or shows a commercial game.
- A video without the credits that its license asks for.

## Calls

`/asocialmedia-tools:write-es-builder-posts [from] [to]`. `webui-v1.2.0`, `v1.2.0` and `1.2.0` mean the same tag.

| Call | Range | With the tags of today |
| --- | --- | --- |
| no value | previous git tag to newest git tag | webui-v1.2.0 to webui-v1.2.1 |
| `1.0.0` | this git tag to newest git tag | webui-v1.0.0 to webui-v1.2.1 |
| `1.0.0 1.1.0` | first git tag to second git tag | webui-v1.0.0 to webui-v1.1.0 |

Only tags of the form webui-vX.Y.Z count. The tag is for the whole repository, not only for the web UI. All other rules for the range,
and the error messages, are those of the old skill.

## Result

~~~text
/workspace/.aitools/social-media/es-builder/2026-12-29-1430-v1.0.0-v1.1.0/
  LINKED-IN.md, BLUE-SKY.md, MASTODON.md    only the text to paste
  20261229143005_es-builder.mp4             one video for all networks
  ALT-TEXT.md                               description of the video
  facts.md                                  chosen changes with proof, what was left out, credits
  storyboard.json                           the script of the video
~~~

The working files go to `~/.cache/es-builder-posts`.

## Reading a release

There is no changelog, and each GitHub release has the same text. So the proof is the diff between the tags. The specs in
`docs/superpowers/specs` that are new in the range help to understand a change, but a claim needs the code.

### How a change reaches people

The script gives each changed file one of these groups. The agent uses them as a hint and reads the diff before it decides.

| Group | Files | Words for the post |
| --- | --- | --- |
| update | `webui/`, `package/`, `builder/lib/package.sh` | "Install the update in the web UI." |
| image | `provision/common/`, `provision/rpi4/`, `overlay/`, `controllers/`, `builder/` (other files), `build.sh`, `build.conf.example` | "Build a new image." |
| vm | `provision/vm/` | Only for the VM images, which are for tests. Normally left out. |
| project | everything else, for example tests, docs, website, media, workflows | Never a reason for a post. |

- If a post names changes of both groups, it says for each one what is needed.
- Updates work since webui-v1.0.0, but this tag itself has no GitHub release. An older image needs the first install over SSH, or a new image. LinkedIn says so only when the
  range starts at webui-v1.0.0.
- The update is there only after the GitHub release has its file for the Raspberry Pi (`emustation-rpi4-X.Y.Z.esu`). `start` asks the public
  GitHub API for it, without a login. If the release or the file is missing, or if there is no network, the skill still makes everything, and it
  tells Marcel at the end to check the release before he posts.

### Three kinds of releases

| The range has | Result |
| --- | --- |
| at least one new thing that a recording can show | posts and video |
| only fixes, or new things that no recording can show | posts, no video |
| nothing that a user notices, such as webui-v1.2.0 to webui-v1.2.1 (move of the repository) | no posts. The skill writes only facts.md, says why, and names a larger range that would have news. |

Choose one to three changes, by the rules of the old skill.

## Posts

Readers are people with a Raspberry Pi who like old games, and developers who like to build things themselves. Many never heard of the project.

- Compact: short points with "•", not paragraphs. Marcel rejected prose before.
- Order: what is new, in one sentence that also says what EmuStation Builder is; then the points; then how to get it; then the limits.
- Links: https://hardcodevibes.github.io/es-builder/ and https://hardcodevibes.github.io/. The word HardCodeVibes is in the text.
- LinkedIn and Mastodon say that no games are included. On Bluesky, when there is room.
- "Runs on a real Raspberry Pi 4" is allowed for the project (confirmed by Marcel on 2026-12-28). For a new change, no post says that it was
  tested on a Pi, because the skill cannot know it. The skill asks Marcel at the end if he tested it.
- Never name a commercial game. Names of consoles are fine.
- Hashtags: #OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes. Mastodon has exactly these five.
- With a video, MASTODON.md has one sentence that AI helped to make the video.
- The skill humanizer edits all texts when it is installed, then the agent compares them with facts.md.

| Network | Limit |
| --- | --- |
| LinkedIn | 3,000 characters, aim for 600 to 1,200, first paragraph at most 140 |
| Bluesky | 300 characters with everything |
| Mastodon | 500 characters, each link counts as 23. Alt text: at most 1,500, so it fits all networks. |

Fosstodon forbids commercial promotion. The posts are about a free project, so they have no word about buying anything.

## Video

One MP4: 30 to 60 seconds, else the same format as the old skill. The shorter minimum is for releases with one new thing.

| Scene | Seconds |
| --- | --- |
| Hook: a short chat | 4 to 5 |
| Logo: "EmuStation Builder" and what it does | 3 to 3.5 |
| TV: EmulationStation, then a free game | about 6 |
| One to three times: a card and a clip with a change | 4 + 7 to 12 |
| End: name, "Free and open source. Bring your own games.", short links, credits | 6 to 7 |

- The TV clip is always there and always comes from the recording `tv`. The agent chooses only its text.
- A change that no recording can show may have a card without a clip, but at least one change has a clip.
- The end card has the short links `kloubi-l.ink/es-builder` and `kloubi-l.ink/hardcodevibes`. Only the video has short links.
- The pictures of the first announcement (TV, phone, gamepad) become part of the picture set.
- The game always runs at normal speed (speed 1). Marcel saw it as an error before when it was faster.

### Credits and license

The TV clip shows EpicNoir and Nova the Squirrel, so each video has the license CC BY-NC-SA 4.0. The script writes the credits. The agent cannot
change or remove them.

- config.json has a fixed list of works: EpicNoir, Nova the Squirrel, Thwaite, Libbet and the Magic Floor, each with author, license and link.
  It also says for each known scene which works it shows and which parts are replayed. The end card joins these for all used recordings.
- A new scene names its works and replayed parts itself, with the names of the fixed list. The script turns them into credits. An unknown
  name, or a scene that says nothing, stops the render. "None" is a valid answer and must be written down.
- The license line is: "This video: CC BY-NC-SA 4.0. The games keep their own licenses." This is the same rule as in
  `media/epicnoir/README.md` of es-builder, where a game with GPL graphics is also seen.
- The end card also says: "Recorded on a computer, not on a Raspberry Pi." If a used scene has replayed parts, such as Bluetooth or the
  build, it names them.
- facts.md gets the same credits with all links, and the note that the video must not be used for paid ads.
- The credits are small print. They do not count for the reading time, because facts.md has them in full. They must fit on the end card at a
  fixed smallest size. If they do not fit, the render stops, and the agent uses fewer recordings.

### Recordings

The recorder is `scripts/demos` of es-builder. A test on 2026-12-28 recorded the scenes upload and hotspot of webui-v1.1.0, webui-v1.2.0 and
webui-v1.2.1 with the recorder of today. webui-v1.0.0 failed, because its pages are different.

- The script puts the state of TO into the cache with `git archive`, and puts `scripts/demos` of HEAD over it. So the web UI is the released one, and
  the recorder is the newest one.
- For a TO before webui-v1.1.0 there is no video.
- The copy is changed: the web scenes record at double resolution, and the web UI shows the version of TO (the version is in `lib/webui.sh` two times). The
  script has a list of these changes, and a test for each one. If the code does not fit any more, it stops and names the file and the text. It
  never records silently in low quality.
- The scene `update` is not available. It belongs to the step from 1.2.0 to 1.2.1 in several files, so it would show a wrong version. A post can still
  write about updates.
- If a chosen change has no scene, the agent writes one in the copy, with only the free games that the recorder has. It offers Marcel the scene
  for es-builder, but does not put it there.
- A recording is used again when TO, the recorder and the scene are the same.
- The recordings already show the pointer and the clicks, so the film draws none.
- Web scenes and the TV have different sizes. The film takes the size from the recording.

## Tools

Everything comes from `record.sh` of es-builder and its cache `~/.cache/es-builder-demos` (about 2 GB): Chromium, playwright-core, ffmpeg, EmulationStation,
the theme and the games. The first setup builds EmulationStation and needs Debian 12, a C++ compiler, Go, `tailwindcss` and internet, but no root. The film uses
the same Chromium and ffmpeg. Sheets of pictures are drawn with Chromium, so ImageMagick and Firefox are not needed. The skill does not need the caches of
the other two skills. When a tool cannot be installed, the posts are still made, and the skill names what is missing.

## Checks by the script

- Posts: the checks of the old skill with the addresses and hashtags of this skill, and a warning when LinkedIn or Mastodon does not say that games are not included.
- Storyboard: the checks of the old skill, plus: the TV clip is there and comes first, speed 1 for games, one to three changes, works named for each recording.
- Video: the checks of the old skill with 30 to 60 seconds, and it is newer than its storyboard.
- When there are no posts because there is no news, `check` accepts a folder with only facts.md. The agent tells the script about this with an own option, so
  forgotten posts are still an error.

## Hard rules

The seven hard rules of the old skill apply. The skill sends only anonymous requests that read, to GitHub and to the download servers of the tools.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **1. Own skill with its own copy of film and scripts (chosen by Marcel)** | The other skills stay untouched, and the folder can be copied alone. Some code exists three times. |
| 2. Shared kit for all skills | Each error is fixed once. A copied folder does not work alone any more, and both finished skills must change. |
| 3. Make the old skill work for both projects | Least new code. Recorder, tags, license and readers are different, so the instructions get long and full of special cases. |

Marcel also chose a video that shows the TV first, not only the new parts of the web UI.

## Marketplace

- New folder `plugins/asocialmedia-tools/skills/write-es-builder-posts` with SKILL.md (`disable-model-invocation: true`, below 500 lines), config.json, references,
  scripts and film (fonts with licenses, the icon of es-builder).
- The skill is MIT like the marketplace. The icon is Marcel's own work and may be used here. No recording, game or theme file is in the repository.
- Version 0.4.0 in both manifests and in `test/marketplace.test.mjs`. New descriptions in the manifests and the Claude catalog.
- README.md and CLAUDE.md describe the skill and say what to check when `scripts/demos` of es-builder changes, and that a bug in shared code must be
  checked in three copies.

## Tests

- `node --test` without network, browser and ffmpeg: tags and range, groups of files, answer of the GitHub API (from a fixture), storyboard, credits, changes to the recorder (with small
  copies of its files), posts, the case without news, SKILL.md.
- `claude plugin validate` for the marketplace and the plugin.
- One real run with webui-v1.0.0 to webui-v1.1.0 up to the finished files, and one with webui-v1.2.0 to webui-v1.2.1, which must end without posts. Marcel looks at the result.

## Left to the builder

- Names of commands, error codes and files, and the exact fields of storyboard.json.
- Which files are copied from the old skill, and how much of them.
- Timing, colors and pictures inside the look of the first announcement. The model is in `~/.cache/es-builder-announcement-film`: its film page
  (`film/`) and `storyboard.json` with the pictures of the TV, phone and gamepad. Take only the look from there. Its scripts were changed for one session (fixed
  paths, fixed tag), so start from the scripts of the old skill.

## Sources

Read on 2026-12-29: https://code.claude.com/docs/en/skills.md, https://fosstodon.org/api/v2/instance (500 characters, 23 for a link, video up to 99 MB, alt text up to 10,000,
no commercial promotion), https://hub.fosstodon.org/coc/ (AI note, from a search result). The limits of LinkedIn and Bluesky come from the old skill and were not confirmed again. News
reports say that Bluesky allows videos of 10 minutes and 300 MB since August 2026.
