# Recordings

es-builder has its own recorder in scripts/demos. It starts the real EmulationStation and the real web UI on this computer and uses them like
a person. `record` runs a scene and keeps its pictures. The pointer, the clicks and the cuts are already in the recording.

COPY is the copy of the project in the cache (`copy` of `setup`). It has the web UI of TO and the newest recorder. Change files only
there, never in the project itself.

## Choose a scene

| Scene | What it shows |
| --- | --- |
| `tv` | EmulationStation on the TV: some systems, then the free game Nova the Squirrel. Each video starts with it. |
| `overview` | The web UI and the TV side by side: upload a game, then play it. |
| `upload` | Choose two files, check them, save them, and see them in the list. |
| `games` | Search a game, give it a new name, save it, and start it. |
| `usb` | Import games from a USB stick. |
| `controllers` | Pair a controller with Bluetooth. |
| `hotspot` | Start a Wi-Fi hotspot on the Raspberry Pi. |
| `build` | The command that builds an image, replayed and shortened. |

- The scene `update` is not available. It shows a fixed step between two versions, so it would show a wrong version. A post can still
  write about updates.
- `newScenes` of `start` has the scenes that are new in the range. These often fit.
- A new scene of es-builder that is not in this table needs its credits, see below.
- Record the scene and look at its sheet. An old scene can show an old feature well, but not the change.

Some parts are replayed, because they need a device: Bluetooth, Wi-Fi, the USB stick, the start of a game from the web UI, and the build. The
script writes this on the end card. Never claim something else in a text.

## Write a scene

Write a new scene when no scene shows the change well:

1. Copy the scene that is closest to a new file in COPY/scripts/demos/scenes, for example `ready.mjs`. The name of the file is the
   name for `record`. Use small letters and hyphens. Do not change the old scene.
2. Add the line for the credits.
3. Change these parts:

   | Part | What it does |
   | --- | --- |
   | `export const path` | The first page, for example `'/games'` |
   | `export async function prepare(paths)` | Makes files before the start. `paths.games` has the free games, `paths.home` the home folder of the console. It can be left out. |
   | `export default async function play(stage, paths)` | What people see. It must call `stage.start()` first. |

4. Run `record` with the new name, and look at the sheet.

### What a scene can do

| Function | What it does |
| --- | --- |
| `stage.page` | The Playwright page, to find things and to wait for them |
| `stage.start()` | The recording begins. What comes before it is not visible. |
| `stage.click(target)` | Moves the pointer to a Playwright locator and clicks. People see a ring. |
| `stage.moveTo(x, y)` | Moves the pointer, for example away from a text |
| `stage.type(text)` | Types like a person |
| `stage.wait(ms)` | Gives people time to read |
| `stage.cut(work)` | Does something that nobody must see, for example a long wait |

- After `start`, click only with `stage.click`. Else people see no pointer.
- Wait for the result of each action, for example with `waitFor()` of a locator. A fixed time can be too short.
- Give each important picture 1.5 to 3 seconds. The film can make it slower, but it cannot show more.
- The window has 1088 x 680 pixels. `addGame` in COPY/scripts/demos/lib/samples.mjs adds a free game with its cover.
- The recorder already puts one empty game into some systems. Look at the sheet before you write a number of games.

### The line for the credits

The video must name the works that it shows. So each new scene has this line:

```js
// credits: {"works": ["thwaite"], "replayed": []}
```

In a file with the ending .sh, it starts with `#`.

- Name only what people can see in the scene. `works` has only these names: `epicnoir` (the theme on the TV), `nova`, `thwaite` and `libbet` (games).
- `replayed` has each part that is not real, in a few words, for example `"Bluetooth"`. The end card shows them.
- An empty list means "none". You must write it down. Without the line, `record` gives the error `no-credits`.
- When you change an old scene in COPY, it needs the line, too. The same is true when es-builder changed a scene after the last update of this
  skill. Then it can show another game.

### Only free games and made-up data

Everything in a recording can become public. Use only the free games that the recorder has. Never add another game, not even its name. Use no
real names, addresses, passwords or Wi-Fi names. Look for private paths in the sheet. The dashboard shows
the IP address and the memory of this computer. Keep that part out of the picture with the camera.

### Offer the scene to Marcel

A new scene can be useful for es-builder, too. At the end, give Marcel the path of the file in COPY and say in one sentence what it shows.
Do not put it into the project.

## Limits

- The recorder needs Debian 12, a C++ compiler, Go, `tailwindcss` and internet for the first setup. It needs no root.
- The second tag must be webui-v1.1.0 or newer.
- A recording is used again when the tag, the recorder and the scene are the same.
- Do not record while scripts/demos/record.sh of es-builder runs. Both use the same cache and the same port.
- When a command is killed hard (SIGKILL) or ends with `timeout`, its programs can still run for a while, for example Xvfb. Wait until they end before you
  record again.
