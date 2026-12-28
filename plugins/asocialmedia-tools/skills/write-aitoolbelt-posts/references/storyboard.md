# Storyboard

storyboard.json is the script of the video. It has the git tag TO and a list of scenes. The film page draws the design, so you
write only texts, times and places. `stills`, `render` and `check` name each wrong field with its place, for example
`scenes[3].captions[1].at`. They refuse a field name that is not in this file.

## Scenes

The first scene is a hook, and the last one is an end. The film needs two or three clips. Put a card before each clip.

| Type | Fields |
| --- | --- |
| `hook` | `seconds`, `background`, `messages`: a short chat with 1 to 4 entries of `side` (`left` or `right`), `text` and `at` |
| `logo` | `seconds`, `text`. The icon and the name come by themselves. |
| `card` | `seconds`, `background`, `title` (a list of 1 or 2 lines), `text`, `picture` |
| `clip` | `recording` (name of the scene), `label`, `parts`, `camera`, `captions`. It has no `seconds`: its length comes from its parts. |
| `end` | `seconds`, `text`, `replayed`. The short links `kloubi-l.ink/vscode-aitoolbelt` and `kloubi-l.ink/hardcodevibes`, and "Part of HardCodeVibes" come by themselves from `film/film.js`. Only the video has short links. The posts keep the long addresses. |

Set `"replayed": true` in the end when a clip shows an agent. The recorded scenes replay the agent dialog, and the end card
then says so. A scene without an agent does not need it. When a recording has an
agent and `replayed` is not true, the check reports a problem.

## Limits of the texts

| Text | Characters |
| --- | --- |
| `message` of a hook | 36 |
| `logo` text | 46 |
| `title` line of a card | 14 |
| `card` text | 90 |
| `label` of a clip | 16 |
| `caption` of a clip | 34 |
| `end` text | 44 |

Text with wide letters gets smaller by itself. A title line keeps its full size up to about 11 characters.

Each text must stay long enough: 0.4 seconds for each word, and at least 1.5 seconds. For a card, the words of the title and
the text count together. So 4 seconds are enough for 10 words. For the hook, the time after the last message counts. This is the least
that the script accepts. Give more time when you can, because people should be able to read a text twice.

## Colors and pictures

- `background`: `blue`, `orange`, `yellow`, `green`, `purple`, `black`. Use another color for each card. A clip takes
  the color of the card before it.
- `picture`: `lock`, `designs`, `board`, `checklist`, `chart`, `form`, `tools`, `api` (curly brackets), `chat`.
- An own picture is `{ "svg": "..." }`. It has only the elements `rect`, `circle`, `path` and `g`, without the `svg` element around them. The
  area is 540 x 540. Allowed are attributes for place, size, `fill`, `stroke`, `opacity` and `transform`. Styles, scripts and addresses are
  refused. The shapes appear one after the other.

## Times and places in a clip

**All times in `parts`, `camera` and `captions` are seconds in the recording, not in the film.** Only `seconds`, and `at` of a message
in the hook, count from the start of the scene. `--at` of `stills` uses seconds in the film.

1. Look at the sheet of the recording. The label below each picture is its second. Choose the seconds that show the change.
2. One picture for each second is too rough for a click. Take the exact time from `clicks` of `record`. Each entry has `at` (seconds in the
   recording) and the place `x`, `y` in the window. For other exact moments, look at the pictures in the folder `frames` of the
   recording. `frames` in the file `rec.json` next to it has their times, in milliseconds.
3. Write the `parts`: `from`, `to` and `speed`. 1 is normal, 0.85 gives more time to read, 1.5 is faster. Parts go forward and do not
   overlap. Leave out waiting time and each cut in `cuts` of `record` (also in milliseconds).
4. Write the `camera`: at the time `at`, the camera goes to the place `x`, `y` with `zoom` from 1 to 3. The place is the middle of the
   picture, in pixels of the recorded window (`window` in rec.json, normally 960 x 540). For a click, take the place from `clicks`. For other
   places, measure in the sheet how far the place is from the left and the top of its picture, as a share of the picture. Half of the width is x 480. The picture never leaves the window.
5. Write the `captions`: at the time `at`, the text changes. It stays until the next one, or until the end of the clip.

- The first entry of `camera` and `captions` can have the time 0. Then it is there from the start of the clip.
- An entry between two parts comes with the start of the next part. An entry after the last part is an error.
- Entries are in the order of time.
- A zoom of 1.3 to 1.8 is good for text in VS Code. Start with 1 when people must see where they are.
- The film draws the pointer and a ring at each click. A ring can come up to 0.14 seconds late. If the button is already gone or changed then, end the
  part at least 0.02 seconds before `at` of the click, as the first and the third clip in the example do. Start the next part when the
  result is there.

**After a new recording of a scene, all its times can move.** Look at the new sheet and run `stills` again.

## Plan for 50 seconds

The film must have 45 to 60 seconds.

| Scene | Seconds |
| --- | --- |
| Hook: a problem that everybody knows | 4 to 5 |
| Logo: what AI ToolBelt is | 3 to 3.5 |
| Three times: a card with one benefit | 4 to 4.5 each |
| Three times: a clip that shows it | 7 to 10 each |
| End | 5 to 5.5 |

With two clips, use two cards and make each clip 13 to 16 seconds long. A clip has the length of its parts: (`to` - `from`) / `speed`, all added.

- A message at 0 is complete in the first picture. Players often show this picture as preview.
- One idea for each card and caption. The caption says what the person sees now.
- Several clips can use the same recording. Show other parts of it each time.

## Example

This storyboard is for v1.4.1 to v1.5.0, with one big feature and one recording. It has 50 seconds. Use its form, but take the times from
your own recording.

```json
{
  "tag": "v1.5.0",
  "scenes": [
    {
      "type": "hook", "seconds": 5, "background": "blue",
      "messages": [
        { "side": "left", "text": "Does our checkout still work?", "at": 0 },
        { "side": "right", "text": "My AI agent can test it.", "at": 1.3 },
        { "side": "right", "text": "I only check its plan.", "at": 2.7 }
      ]
    },
    { "type": "logo", "seconds": 3.4, "text": "AI agents, safely at work in your VS Code." },
    { "type": "card", "seconds": 4.6, "background": "orange", "title": ["Just ask", "for a test."], "text": "It plans the steps for you.", "picture": "chat" },
    {
      "type": "clip", "recording": "api-agent", "label": "API tools",
      "parts": [
        { "from": 1.2, "to": 4.5, "speed": 1 },
        { "from": 4.5, "to": 5.9, "speed": 0.65 }
      ],
      "camera": [
        { "at": 0, "x": 240, "y": 70, "zoom": 1.8 },
        { "at": 4.8, "x": 760, "y": 420, "zoom": 1.6 }
      ],
      "captions": [
        { "at": 0, "text": "Ask in plain words." },
        { "at": 4.5, "text": "It suggests a workflow." }
      ]
    },
    { "type": "card", "seconds": 4.2, "background": "yellow", "title": ["Read it", "first."], "text": "See each step before you save it.", "picture": "checklist" },
    {
      "type": "clip", "recording": "api-agent", "label": "Review",
      "parts": [
        { "from": 7.6, "to": 14.1, "speed": 0.85 }
      ],
      "camera": [
        { "at": 0, "x": 480, "y": 270, "zoom": 1 },
        { "at": 10.2, "x": 370, "y": 190, "zoom": 1.3 },
        { "at": 12.7, "x": 760, "y": 430, "zoom": 1.45 }
      ],
      "captions": [
        { "at": 0, "text": "What it does, and where." },
        { "at": 10.2, "text": "Open a step. Read the code." },
        { "at": 12.4, "text": "Approve it when you agree." }
      ]
    },
    { "type": "card", "seconds": 4.4, "background": "green", "title": ["It runs when", "you say so."], "text": "Each run needs your click.", "picture": "api" },
    {
      "type": "clip", "recording": "api-agent", "label": "Run request",
      "parts": [
        { "from": 25, "to": 27.75, "speed": 0.68 },
        { "from": 28.75, "to": 33.9, "speed": 0.95 }
      ],
      "camera": [
        { "at": 0, "x": 480, "y": 270, "zoom": 1 },
        { "at": 26.7, "x": 640, "y": 400, "zoom": 1.3 },
        { "at": 28.75, "x": 300, "y": 420, "zoom": 1.6 },
        { "at": 30.8, "x": 480, "y": 190, "zoom": 1.25 }
      ],
      "captions": [
        { "at": 0, "text": "You allow one run." },
        { "at": 28.75, "text": "The agent reads the result." },
        { "at": 31.4, "text": "All four steps passed." }
      ]
    },
    { "type": "end", "seconds": 5.5, "text": "Free and open source.", "replayed": true }
  ]
}
```
