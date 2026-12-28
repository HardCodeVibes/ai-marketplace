# Recordings

AI ToolBelt has demo scenes. Each scene starts a real VS Code with the real extension in a browser and uses it like a person.
`record` runs a scene and keeps sharp pictures, the moves of the pointer and the clicks.

COPY is the copy of the project in the cache (`copy` of `setup`). Change files only there, never in the project itself.

## Choose a scene

- `scenes` of `setup` has all names. `newScenes` of `start` has the scenes that are new in the range. These often fit.
- COPY/scripts/demos/demos.json says in `title`, `alt` and `covers` what a scene shows. `"agent": true` means that it has an agent.
- The function `play` in COPY/scripts/demos/scenes/SCENE.ts has all that happens in the recording.
- `record` gives `clicks` for each recording: the time `at` in seconds in the recording, and the place `x`, `y` in the window. Clicks
  inside of a cut are not in the list. Use these values in the storyboard.
- Record the scene and look at its sheet. An old scene can show an old feature well, but not the change.

**The dialog of the agent is replayed.** The scene has the lines of the agent, and a small program plays them. VS Code, AI ToolBelt and the
calls of its tools are real. Say this when it matters, and set `"replayed": true` in the end of the storyboard. Never claim that a
real agent was recorded.

## Write a scene

Write a new scene when no scene shows the change well:

1. Copy the scene that is closest to a new file in COPY/scripts/demos/scenes, for example `board-filter.ts`. The name of the file is the
   name for `record`. Use small letters and hyphens. Do not change the old scene: a new recording of it replaces the old one, also
   when it fails.
2. Change the parts of `export const scene: Scene`:

   | Part | What it does |
   | --- | --- |
   | `window`, `scale` | Always `{ width: 960, height: 540 }` and `1`. Then the film is sharp. |
   | `openFolder` | The folder that VS Code opens, below the work folder |
   | `docker` | Only with an agent: `container: 'running'`, `image: true`, the installed agents such as `agents: ['claude']`, and their `dialogs`. With these values, the environment is ready at the start. |
   | `setup(workDir)` | Writes the sample files |
   | `prepare(stage)` | Opens files and closes what is in the way. It is not in the recording. |
   | `play(stage)` | What people see |

3. Run `record` with the new name, and look at the sheet.

A dialog is a list of these steps:

- `{ waitFor: 'text' }` waits for the next text that is sent to the agent. It must have these words, else the scene fails. An empty
  text accepts everything. Texts that AI ToolBelt sends to the agent count, too, for example the result of a review.
- `{ say: 'text' }` writes a line.
- `{ pause: 300 }` waits, in milliseconds.
- `{ call: 'vscode_...', arguments: {...} }` calls a real tool of AI ToolBelt. If the tool gives an error, the scene fails. The value
  `'$id'` in the arguments becomes the last id that a tool returned, for example `{ requestId: '$id' }`.

### What a scene can do

| Function | What it does |
| --- | --- |
| `stage.click(target)` | Moves the pointer to a Playwright locator and clicks. The film shows a ring. |
| `stage.drag(source, target)` | Drags something with the pointer |
| `stage.moveTo(x, y)` | Moves the pointer, for example away from a text |
| `stage.type(text)` | Types like a person |
| `stage.press(key)` | Presses a key, for example `Enter` or `Control+b` |
| `stage.command(title)` | Runs a command with the Command Palette |
| `stage.webview(selector)` | Waits for a page of AI ToolBelt and gives its content, to find a target for a click |
| `stage.hold(ms)` | Gives people time to read |
| `stage.cut(work)` | Waits for something that nobody must see. The film cannot use this time. |

- `stage.page` is the Playwright page. In `play`, click only with `stage.click`. Else the film shows no pointer and no ring.
- Wait for the result of each action, for example with `waitFor()` of a locator. A fixed time can be too short.
- Give each important picture 1.5 to 3 seconds with `hold`. The film can make it slower, but it cannot show more.
- For an agent, use `openAgent` and `writeDemoShop` from `../lib/environment.ts`, as the other scenes do.
- Import with the full file name, such as `../lib/stage.ts`.

### Only made-up data

Everything in a recording can become public. Use made-up names, shops and numbers, such as the web shop of the other scenes. Use no
real names, email addresses, tokens or company data. A server in a scene runs only on 127.0.0.1. Look for private paths in the sheet.

### Offer the scene to Marcel

A new scene can be useful for AI ToolBelt, too. At the end, give Marcel the path of the file in COPY and say in one sentence what it shows.
Do not put it into the project.

## Limits

- The recordings need Chromium. Firefox can only draw the film, and only when Chromium does not start.
- Firefox needs system libraries such as libgtk-3. They are not in the container of AI ToolBelt, and the skill
  does not install them. So Firefox does not start there, and the script gives the error `no-browser`.
- The setup installs tools only inside a Linux container.
- The second tag must be v1.1.0 or newer.
- A recording is used again when the tag and the scene are the same. After a change in `fixtures`, `fake` or `lib` of COPY/scripts/demos, `record` makes
  each scene again when you ask for it.
- After an update of this skill, own changes in COPY/scripts/demos/lib can get lost. Own scenes stay.
- Do not record while `npm run demos` of AI ToolBelt runs. Both use the same folder in /tmp.
- When a command is killed hard (SIGKILL), its programs can still run for a while, for example a browser. Wait until they end before you
  record again.
