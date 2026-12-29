# Storyboard

storyboard.json is the script of the video. It has the git tag TO and a list of scenes. The film page draws the design, so you
write only texts, times and places. `stills`, `render` and `check` name each wrong field with its place, for example
`scenes[4].captions[1].at`. They refuse a field name that is not in this file.

## Scenes

The order is fixed: a hook, a logo, a clip of the recording `tv`, then the changes, then an end. The changes are one to three cards and one to
three clips. They start with a card. Put a card before each clip.

| Type | Fields |
| --- | --- |
| `hook` | `seconds`, `background`, `messages`: a short chat with 1 to 4 entries of `side` (`left` or `right`), `text` and `at` |
| `logo` | `seconds`, `text`: what EmuStation Builder does. The icon and the name come by themselves. |
| `card` | `seconds`, `background`, `title` (a list of 1 or 2 lines), `text`, `picture` |
| `clip` | `recording` (name of the scene), `label`, `parts`, `camera`, `captions`. It has no `seconds`: its length comes from its parts. |
| `end` | `seconds` (at least 6), `text` |

The end card gets more by itself: the short links `kloubi-l.ink/es-builder` and `kloubi-l.ink/hardcodevibes`, "Part of HardCodeVibes", and the
credits in small print. You cannot change the credits. They come from the recordings that the film uses. Only the video has short links.
The posts keep the long addresses.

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
that the script accepts. Give more time when you can, because people should be able to read a text twice. The credits do not count.

## Colors and pictures

- `background`: `blue`, `red`, `orange`, `yellow`, `green`, `purple`, `black`. Use another color for each card. A clip takes
  the color of the card before it. The TV clip is red, so do not use red for the first card.
- `picture`: `tv`, `phone`, `gamepad`, `lock`, `designs`, `board`, `checklist`, `chart`, `form`, `tools`, `api` (curly brackets), `chat`.
- An own picture is `{ "svg": "..." }`. It has only the elements `rect`, `circle`, `path` and `g`, without the `svg` element around them. The
  area is 540 x 540. Allowed are attributes for place, size, `fill`, `stroke`, `opacity` and `transform`. Styles, scripts and addresses are
  refused. The shapes appear one after the other.

## Times and places in a clip

**All times in `parts`, `camera` and `captions` are seconds in the recording, not in the film.** Only `seconds`, and `at` of a message
in the hook, count from the start of the scene. `--at` of `stills` uses seconds in the film.

1. Look at the sheet of the recording. The label below each picture is its second. Choose the seconds that show the change.
2. One picture for each second is too rough for a page change or a click. There is no list of clicks. Look at the pictures in the folder
   `frames` next to the sheet. There are 30 for each second: `00060.jpg` is second 2.0.
3. Write the `parts`: `from`, `to` and `speed`. 1 is normal, 0.85 gives more time to read, 1.5 is faster. Parts go forward and do not
   overlap. Leave out waiting time. **`tv` and `overview` always have speed 1**, because a game must run at its normal speed.
4. Write the `camera`: at the time `at`, the camera goes to the place `x`, `y` with `zoom` from 1 to 3. The place is the middle of the
   picture, in pixels of the recorded window (`window` of `record`: 1280 x 720 for `tv`, normally 1088 x 680 for the web UI). Measure in the
   sheet how far the place is from the left and the top of its picture, as a share of the picture. The picture never leaves the window.
5. Write the `captions`: at the time `at`, the text changes. It stays until the next one, or until the end of the clip.

- The first entry of `camera` and `captions` can have the time 0. Then it is there from the start of the clip.
- An entry between two parts comes with the start of the next part. An entry after the last part is an error.
- Entries are in the order of time.
- The text of the web UI is small. A zoom of 1.2 to 2 makes it readable on a phone, but it can cut off a column. Look at the stills.
- Change the caption when the page changes, not later.
- For the TV clip, about 6 seconds are enough: the systems, then the game. End the first part before the page slides away.

**After a new recording of a scene, all its times can move.** Look at the new sheet and run `stills` again.

## Plan

The film must have 30 to 60 seconds.

| Scene | Seconds |
| --- | --- |
| Hook: a problem or a question that everybody knows | 4 to 5 |
| Logo: what EmuStation Builder does | 3 to 3.5 |
| TV: EmulationStation, then a free game | about 6 |
| One to three times: a card with one change | 4 |
| One to three times: a clip that shows it | 7 to 12 |
| End | 6 to 7 |

A clip has the length of its parts: (`to` - `from`) / `speed`, all added.

- A message at 0 is complete in the first picture. Players often show this picture as preview.
- One idea for each card and caption. The caption says what the person sees now.
- Several clips can use the same recording. Show other parts of it each time.
- A change that no recording can show can have a card without a clip.

## Example

This storyboard is for webui-v1.0.0 to webui-v1.1.0. An agent wrote the scenes `ready` and `bulk` for it, because no
scene showed these changes. Use its form, but take the times from your own recordings.

```json
{
  "tag": "webui-v1.1.0",
  "scenes": [
    {
      "type": "hook",
      "seconds": 4.6,
      "background": "blue",
      "messages": [
        { "side": "left", "text": "Why does my game not start?", "at": 0 },
        { "side": "right", "text": "Look at the dashboard.", "at": 1.5 }
      ]
    },
    {
      "type": "logo",
      "seconds": 3.4,
      "text": "Turns your Pi 4 into a retro console."
    },
    {
      "type": "clip",
      "recording": "tv",
      "label": "On the TV",
      "parts": [
        { "from": 3.6, "to": 5.7, "speed": 1 },
        { "from": 20, "to": 24, "speed": 1 }
      ],
      "camera": [
        { "at": 0, "x": 640, "y": 360, "zoom": 1 }
      ],
      "captions": [
        { "at": 0, "text": "Browse your systems." },
        { "at": 20, "text": "Play." }
      ]
    },
    {
      "type": "card",
      "seconds": 4.6,
      "background": "yellow",
      "title": [
        "Ready",
        "to play?"
      ],
      "text": "The web page tells you what is missing.",
      "picture": "checklist"
    },
    {
      "type": "clip",
      "recording": "ready",
      "label": "Dashboard",
      "parts": [
        { "from": 0.2, "to": 3.2, "speed": 0.8 },
        { "from": 4, "to": 6.4, "speed": 0.8 }
      ],
      "camera": [
        { "at": 0, "x": 554, "y": 189, "zoom": 1.8 },
        { "at": 4, "x": 630, "y": 420, "zoom": 1.25 }
      ],
      "captions": [
        { "at": 0, "text": "Two BIOS files are missing." },
        { "at": 4, "text": "One click shows you which ones." }
      ]
    },
    {
      "type": "card",
      "seconds": 4.2,
      "background": "green",
      "title": [
        "Clean up",
        "faster."
      ],
      "text": "Delete several games at once.",
      "picture": "gamepad"
    },
    {
      "type": "clip",
      "recording": "bulk",
      "label": "Games",
      "parts": [
        { "from": 1.8, "to": 6.9, "speed": 1 },
        { "from": 7.6, "to": 10, "speed": 0.9 },
        { "from": 12, "to": 14, "speed": 0.8 }
      ],
      "camera": [
        { "at": 0, "x": 640, "y": 400, "zoom": 1.2 },
        { "at": 12, "x": 544, "y": 330, "zoom": 1.4 }
      ],
      "captions": [
        { "at": 0, "text": "Pick the games to remove." },
        { "at": 5.2, "text": "Delete them together." },
        { "at": 7.6, "text": "Picked one too many? Undo." },
        { "at": 12, "text": "You confirm at the end." }
      ]
    },
    {
      "type": "end",
      "seconds": 6.5,
      "text": "Free and open source. Bring your own games."
    }
  ]
}
```
