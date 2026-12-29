# ai-marketplace

This is the plugin marketplace `hardcodevibes` for AI agents. It has two plugins:

- `exceljs-tools`: its skill `exceljs-bug-review` takes an issue of
  [exceljs/exceljs](https://github.com/exceljs/exceljs) from the review to a released fix in the fork
  [HardCodeVibes/exceljs](https://github.com/HardCodeVibes/exceljs).
- `asocialmedia-tools` has three skills. They post nothing.
  - `write-aitoolbelt-posts` writes posts and records a short video about a release of
    [AI ToolBelt](https://hardcodevibes.github.io/vscode-aitoolbelt/).
  - `write-es-builder-posts` writes posts and records a short video about a release of
    [EmuStation Builder](https://hardcodevibes.github.io/es-builder/).
  - `write-exceljs-posts` writes posts and makes a before/after picture about a release of the fork
    [HardCodeVibes/exceljs](https://github.com/HardCodeVibes/exceljs).

## Install in Claude Code

Add the marketplace in one of these four ways. Then install the plugins that you want.

### 1. owner/repo

```text
/plugin marketplace add HardCodeVibes/ai-marketplace
/plugin install exceljs-tools@hardcodevibes
/plugin install asocialmedia-tools@hardcodevibes
```

### 2. SSH

```text
/plugin marketplace add git@github.com:HardCodeVibes/ai-marketplace.git
/plugin install exceljs-tools@hardcodevibes
/plugin install asocialmedia-tools@hardcodevibes
```

### 3. URL

```text
/plugin marketplace add https://raw.githubusercontent.com/HardCodeVibes/ai-marketplace/main/.claude-plugin/marketplace.json
/plugin install exceljs-tools@hardcodevibes
/plugin install asocialmedia-tools@hardcodevibes
```

### 4. Folder

Use the path of your copy of this repository.

```text
/plugin marketplace add /workspace/ai-marketplace
/plugin install exceljs-tools@hardcodevibes
/plugin install asocialmedia-tools@hardcodevibes
```

**Note:** The folder way also installs the plugins from GitHub (branch `main`), not from your folder. So you do
not see local changes. See [Work on a plugin](#work-on-a-plugin).

## Update

Run these commands in a terminal. Then start Claude Code again.

```sh
claude plugin marketplace update hardcodevibes
claude plugin update exceljs-tools@hardcodevibes
claude plugin update asocialmedia-tools@hardcodevibes
```

## Codex

```sh
codex plugin marketplace add HardCodeVibes/ai-marketplace
```

Then install `exceljs-tools` or `asocialmedia-tools`: in Codex CLI, enter `/plugins` to open the plugin browser. In the ChatGPT desktop
app, use the Plugins Directory. Start a new session after that.

The three skills of `asocialmedia-tools` were not tested in Codex.

## opencode and other agents

opencode reads skills from `~/.claude/skills`. Copy the skill folder there. Run these commands in the root of
this repository:

```sh
mkdir -p ~/.claude/skills
cp -R plugins/exceljs-tools/skills/exceljs-bug-review ~/.claude/skills/
cp -R plugins/asocialmedia-tools/skills/write-aitoolbelt-posts ~/.claude/skills/
cp -R plugins/asocialmedia-tools/skills/write-es-builder-posts ~/.claude/skills/
cp -R plugins/asocialmedia-tools/skills/write-exceljs-posts ~/.claude/skills/
```

The three skills of `asocialmedia-tools` were not tested in opencode or in other agents.

For an update, delete the copy and copy the folder again. Other agents with the Agent Skills format can use the
same folder in their own skills folder.

Do not use the copy and the plugin together on one computer. Claude Code reads the same folder and then shows the
skill twice.

## Work on a plugin

Start Claude Code with a plugin from your folder. For `asocialmedia-tools`, change the name at the end:

```sh
claude --plugin-dir /workspace/ai-marketplace/plugins/exceljs-tools
```

Run the tests in the root of this repository:

```sh
node --test "test/**/*.test.mjs"
```

## Use exceljs-bug-review

```text
/exceljs-tools:exceljs-bug-review 3112
```

The value is the number or the URL of an issue of exceljs/exceljs. You can add a pull request of
exceljs/exceljs. Run the same command again at any time. The skill finds the current step.

In Codex and opencode, ask the agent: "Use the skill exceljs-bug-review with 3112."

| Step | The agent | Marcel |
| --- | --- | --- |
| Review | Checks the computer, reads the issue and pull requests, tests the claims | Approves the result and the issue text |
| Issue | Creates a link with the text, then checks the new issue | Submits the issue |
| Fix | Writes the test and the fix, runs the tests, reviews the code | Creates the branch and decides about each finding |
| Pull request | Creates the commit commands and the link, checks the tests | Commits, pushes, submits and merges |
| Release | Creates the tag commands and waits | Runs them, approves on npm with 2FA, publishes the release |
| Close | Writes the final comment and checks that the issue is closed | Pastes the comment and closes the issue |

### Requirements

- Node.js 24
- git
- A clone of the fork HardCodeVibes/exceljs in `/workspace/exceljs`
- An environment without a GitHub login for the agent, for example a dev container. The maintainer runs the git
  commands outside of it.

The repositories and the folders are in
[config.json](plugins/exceljs-tools/skills/exceljs-bug-review/config.json).

## Why the skill uses no token

An agent reads text from other people: issues, comments and code. Such text can try to give orders to the agent.
A GitHub token in reach of an agent can then leak or be misused. So the skill never asks for a token and never
uses one:

- It sends only anonymous requests that read, to GitHub and npm.
- It runs only git commands that read.
- You submit issues and pull requests in the browser, with links that the skill fills. You run the git commands.

At the start, the skill checks these places:

- the variables `GH_TOKEN`, `GITHUB_TOKEN` and `GITHUB_PAT`
- the login of the GitHub CLI (`gh`)
- the files `~/.git-credentials`, `~/.config/git/credentials` and `~/.netrc`
- git settings: credential helpers, extra HTTP headers and URL rules with a token
- tokens in the URLs of the git remotes

**If it finds one of these, it names the place, never the value, and stops.** An SSH agent, an SSH key,
`GIT_ASKPASS` or a token for npm (`NPM_TOKEN`, `NODE_AUTH_TOKEN`, `~/.npmrc`) gives a warning, but no stop.

This check is not a sandbox. It does not find every secret on a computer.

## Dev containers in VS Code: turn off the forwarding

VS Code brings your Git login into a container by default. With a credential helper, the skill stops. The Dev
Containers extension (`ms-vscode-remote.remote-containers`) has settings for this. The names come from the
extension itself (version 0.493.0). Put these values in your user settings:

```json
{
  "dev.containers.gitCredentialHelperConfigLocation": "none",
  "dev.containers.copyGitConfig": false,
  "dev.containers.githubCLILoginWithToken": false
}
```

- `gitCredentialHelperConfigLocation` (default `global`): with `none`, the extension sets no credential helper.
- `copyGitConfig` (default `true`): with `false`, your `.gitconfig` stays outside the container.
- `githubCLILoginWithToken` (default `false`): leave it off.

These settings were not tested in a real container. The check at the start of the skill shows if they work.

Then rebuild the container. If you need your Git name and email address in the container, set them there.

**SSH agent:** VS Code also forwards a running SSH agent
([Sharing Git credentials](https://code.visualstudio.com/remote/advancedcontainers/sharing-git-credentials)).
Do not run an SSH agent on your computer, or remove its keys with `ssh-add -D`.

**Agents window:** its Dev Container sessions have their own setting. Turn off
`chat.agentHost.devContainer.credentialForwarding.enabled`
([Work with agents in Dev Containers](https://code.visualstudio.com/docs/agents/run/dev-containers#_git-configuration-and-credentials)).

**Note:** These steps stop normal use by git. They do not fully block a program in the container that wants your
login. For that, use a computer or container without your GitHub login.

## Use write-aitoolbelt-posts

The skill makes what you need to announce a release of AI ToolBelt: posts for LinkedIn, Bluesky and Mastodon, and one
silent video of 45 to 60 seconds. **It posts nothing.** It has no login. You post the texts yourself.

You can call it in three ways:

```text
/asocialmedia-tools:write-aitoolbelt-posts
/asocialmedia-tools:write-aitoolbelt-posts v1.4.0
/asocialmedia-tools:write-aitoolbelt-posts v1.4.0 v1.5.0
```

| Values | Changes |
| --- | --- |
| none | From the git tag before the newest one to the newest tag |
| one | From this tag to the newest tag |
| two | From the first tag to the second tag |

In Codex and opencode, ask the agent: "Use the skill write-aitoolbelt-posts with v1.4.0 v1.5.0."

### Result

Each call makes a new folder in `/workspace/.aitools/social-media/vscode-aitoolbelt/`. Its name has the date, the time
and the two tags. The time is the time of the container, often UTC. Without `/workspace/.aitools`, the agent asks you for a folder.

| File | Content |
| --- | --- |
| `LINKED-IN.md`, `BLUE-SKY.md`, `MASTODON.md` | The text to paste |
| `<YYYYMMDDhhmmss>_vscode-aitoolbelt.mp4` | The video. The name has the time of its render, for example `20261228143005_vscode-aitoolbelt.mp4`. |
| `ALT-TEXT.md` | What the video shows |
| `facts.md` | The chosen changes with their proof, and the changes that were left out |

The folder also has `storyboard.json`, the plan of the video. When nobody can see the changes, or the video fails, you
get the posts and `facts.md`, but no video.

The dialog of the agent in the video is replayed. No real agent is recorded.

### Requirements

- The project AI ToolBelt in `/workspace/vscode-aitoolbelt`, with its git tags. The skill needs this folder. It only
  reads it.
- Node.js 24, git and npm
- For the video: a Linux container that is based on Debian, and tag v1.1.0 or newer
- About 2.5 GB of free space for the cache in `~/.cache/aitoolbelt-posts` and `~/.cache/aitoolbelt-demos`. This size was
  measured with one version of AI ToolBelt. Each other version adds a copy of about 0.5 GB.

The folders and the limits are in
[config.json](plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/config.json).

### What goes to the internet

The script of the skill never sends a post. For the video it downloads tools: npm packages, the VS Code server,
browsers and Debian packages. The setup accepts the license terms of the VS Code server for you.

## Use write-es-builder-posts

The skill makes what you need to announce a release of EmuStation Builder: posts for LinkedIn, Bluesky and Mastodon, and one
silent video of 30 to 60 seconds. **It posts nothing.** It has no login. You post the texts yourself.

```text
/asocialmedia-tools:write-es-builder-posts
/asocialmedia-tools:write-es-builder-posts 1.1.0
/asocialmedia-tools:write-es-builder-posts 1.0.0 1.1.0
```

The values work as for `write-aitoolbelt-posts`. `1.1.0`, `v1.1.0` and `webui-v1.1.0` mean the same git tag.

In Codex and opencode, ask the agent: "Use the skill write-es-builder-posts with 1.0.0 1.1.0."

Each video first shows EmulationStation and a free game, because many people do not know the project yet. Then it shows what is new. Each
post says if people get it with an update in the web UI or with a new image.

### Result

Each call makes a new folder in `/workspace/.aitools/social-media/es-builder/`.

| File | Content |
| --- | --- |
| `LINKED-IN.md`, `BLUE-SKY.md`, `MASTODON.md` | The text to paste |
| `<YYYYMMDDhhmmss>_es-builder.mp4` | The video |
| `ALT-TEXT.md` | What the video shows |
| `facts.md` | The chosen changes with their proof, the changes that were left out, and the credits of the video |

The folder also has `storyboard.json`, the plan of the video. With only fixes, you get the posts and `facts.md`, but no video. When
a release has nothing that people notice, you get only `facts.md` with the reason.

**The video has the license CC BY-NC-SA 4.0**, because it shows the theme EpicNoir and the game Nova the Squirrel. Do not use it for paid ads.
The end card has the credits. The video is recorded on a computer, not on a Raspberry Pi, and it says so.

### Requirements

- The project es-builder in `/workspace/es-builder`, with its git tags. The skill only reads it.
- Node.js 24 and git
- For the video: Debian 12, a C++ compiler, Go, `tailwindcss`, and tag webui-v1.1.0 or newer
- About 2 GB of free space for the cache in `~/.cache/es-builder-demos`, and more for the recordings in `~/.cache/es-builder-posts`.
  The first setup can take up to an hour, because it builds EmulationStation.

The folders, the limits and the credits are in
[config.json](plugins/asocialmedia-tools/skills/write-es-builder-posts/config.json).

### What goes to the internet

The script of the skill never sends a post. It asks the public API of GitHub if the release is ready. For the video, the recorder of es-builder
downloads its tools, the theme and the free games.

## Use write-exceljs-posts

The skill makes what you need to announce a release of the fork HardCodeVibes/exceljs: posts for LinkedIn, Bluesky and Mastodon, and one
before/after picture. **It posts nothing.** It has no login. You post the texts yourself.

```text
/asocialmedia-tools:write-exceljs-posts
/asocialmedia-tools:write-exceljs-posts v5.0.1
/asocialmedia-tools:write-exceljs-posts v5.0.1 v5.0.2
```

The values work as for `write-aitoolbelt-posts`. A tag such as `v5.0.0-rc0` counts only when you name it.

In Codex and opencode, ask the agent: "Use the skill write-exceljs-posts with v5.0.1 v5.0.2."

The picture shows a few lines of code and what they print with the original exceljs and with the fork. The skill runs this code with the published
npm packages, so the output is real. When only the fork had a problem, the picture compares two versions of the fork.

### Result

Each call makes a new folder in `/workspace/.aitools/social-media/exceljs/`.

| File | Content |
| --- | --- |
| `LINKED-IN.md`, `BLUE-SKY.md`, `MASTODON.md` | The text to paste |
| `<YYYYMMDDhhmmss>_exceljs.png` | The picture, 2160 x 2700 pixels |
| `ALT-TEXT.md` | What the picture shows |
| `facts.md` | The chosen changes with their proof, and the changes that were left out |
| `demo.cjs`, `result.json`, `picture.json` | The program behind the picture, its measured output, and the title |

When a version is not on npm, or no change shows a difference, you get the posts and `facts.md`, but no picture.

### Requirements

- The fork in `/workspace/exceljs`, with its git tags. The skill only reads it.
- Node.js 24, git and npm
- For the picture: a headless Chromium with its system libraries. The skill uses the one of `write-aitoolbelt-posts` when it is there. Else it
  installs the browser, but not the libraries. The command `setup` of `write-aitoolbelt-posts` installs both.

The folders and the limits are in
[config.json](plugins/asocialmedia-tools/skills/write-exceljs-posts/config.json).

### What goes to the internet

The skill reads the npm registry and installs exceljs and the fork from npm into `~/.cache/exceljs-posts`. Scripts of these packages do not run. It
downloads a browser only when there is none.

## License

[MIT](LICENSE)
