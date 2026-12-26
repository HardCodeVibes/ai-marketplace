# ai-marketplace

This is the plugin marketplace `hardcodevibes` for AI agents. It has one plugin: `exceljs-tools`.
Its skill `exceljs-bug-review` takes an issue of [exceljs/exceljs](https://github.com/exceljs/exceljs) from the
review to a released fix in the fork [HardCodeVibes/exceljs](https://github.com/HardCodeVibes/exceljs).

## Install in Claude Code

Add the marketplace in one of these four ways. Then install the plugin.

### 1. owner/repo

```text
/plugin marketplace add HardCodeVibes/ai-marketplace
/plugin install exceljs-tools@hardcodevibes
```

### 2. SSH

```text
/plugin marketplace add git@github.com:HardCodeVibes/ai-marketplace.git
/plugin install exceljs-tools@hardcodevibes
```

### 3. URL

```text
/plugin marketplace add https://raw.githubusercontent.com/HardCodeVibes/ai-marketplace/main/.claude-plugin/marketplace.json
/plugin install exceljs-tools@hardcodevibes
```

### 4. Folder

Use the path of your copy of this repository.

```text
/plugin marketplace add /workspace/ai-marketplace
/plugin install exceljs-tools@hardcodevibes
```

**Note:** The folder way also installs the plugin from GitHub (branch `main`), not from your folder. So you do
not see local changes. See [Work on the plugin](#work-on-the-plugin).

## Update

Run these commands in a terminal. Then start Claude Code again.

```sh
claude plugin marketplace update hardcodevibes
claude plugin update exceljs-tools@hardcodevibes
```

## Codex

```sh
codex plugin marketplace add HardCodeVibes/ai-marketplace
```

Then install `exceljs-tools`: in Codex CLI, enter `/plugins` to open the plugin browser. In the ChatGPT desktop
app, use the Plugins Directory. Start a new session after that.

## opencode and other agents

opencode reads skills from `~/.claude/skills`. Copy the skill folder there. Run these commands in the root of
this repository:

```sh
mkdir -p ~/.claude/skills
cp -R plugins/exceljs-tools/skills/exceljs-bug-review ~/.claude/skills/
```

For an update, delete the copy and copy the folder again. Other agents with the Agent Skills format can use the
same folder in their own skills folder.

Do not use the copy and the plugin together on one computer. Claude Code reads the same folder and then shows the
skill twice.

## Work on the plugin

Start Claude Code with the plugin from your folder:

```sh
claude --plugin-dir /workspace/ai-marketplace/plugins/exceljs-tools
```

Run the tests in the root of this repository:

```sh
node --test "test/**/*.test.mjs"
```

## Use the skill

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

## License

[MIT](LICENSE)
