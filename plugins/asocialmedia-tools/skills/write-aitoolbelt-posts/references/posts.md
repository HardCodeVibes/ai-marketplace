# Posts

Write each post for its network. Do not write one text in three lengths. The readers are developers, product owners and
managers. It must sound like a developer who tells a colleague what is new.

## Rules

- Simple English: short sentences, common words, active voice, no idioms.
- Start with a problem or a benefit that everybody knows. Then say what is new. A technical word gets a short explanation.
- Say only what facts.md proves. Give no numbers without a source, and no "game changer" language. Name an important limit.
- Do not invent a story, a customer or an experience of Marcel.
- Link https://hardcodevibes.github.io/vscode-aitoolbelt/ in each post.
- Say that AI ToolBelt is part of the project HardCodeVibes, with its address https://hardcodevibes.github.io/. The word
  must be in the text. The hashtag and the address do not count.
- Have at least these hashtags: #OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
- Plain text only. The networks show Markdown marks as they are. So use no `**`, no backticks, no headings and no `[text](address)`.
- No placeholder text, also not in angle brackets.

| Network | File | Limit | Style |
| --- | --- | --- | --- |
| LinkedIn | LINKED-IN.md | 3,000 characters, aim for 600 to 1,200 with the addresses and hashtags | The first paragraph has at most 140 characters and must work alone, because LinkedIn hides the rest behind "see more". Short paragraphs. Benefit for a team. |
| Bluesky | BLUE-SKY.md | 300 characters with everything | One idea, personal and direct. The addresses may be without `https://` to save room. They and the hashtags need about 125 characters. |
| Mastodon | MASTODON.md | 500 characters, each link counts as 23 | For people of fosstodon.org: open source, MIT license, honest about what it does. Exactly the five hashtags, because the server does not want too many. |

**The note about AI:** Fosstodon asks for a note when a video was made with generative AI. So MASTODON.md has one short sentence
such as "I made the video with AI help." The words "video", "AI" and "made" must be in the same sentence. The other two posts do not
have it. Without a video, leave it out.

**The replayed agent:** never write that the video shows a real agent at work. The dialog of the agent is replayed.

## A range with only fixes

- Say who had the problem and when. Then say what is better now, with the numbers from the changelog.
- Do not make the fix bigger than it is. Most people did not have the problem.
- There is no video, so no post has a note about AI or a word about a video.
- A LinkedIn text below 600 characters is fine then. The warning `length-aim` can stay.

The last example in this file shows such a post.

## Typical signs of AI text

Look for these signs in each post and in the texts of the video, also after the skill humanizer. Write the sentence new when you find one.

- Lists of three where two or four things are true: "fast, simple and safe"
- "Not only X, but also Y", and "It is not X, it is Y"
- Dashes everywhere. Use a period or a comma.
- "Excited to announce", "thrilled to share", "say goodbye to"
- "Game changer", "seamless", "powerful", "effortless", "next level", "unlock", "supercharge"
- A question as the first sentence in every post. One of the three may have one.
- A short closing line that sounds deep: "And that changes everything."
- An emoji before each line, and bold labels
- The same sentence in all three posts

## Examples

Example 1 is for v1.0.1 to v1.1.0, and example 2 is for v1.2.0 to v1.3.0. They show the tone and the form. Do not copy
their sentences or their claims.

### LinkedIn, example 1

```text
The plan for a project is often in one tool and the code in another. An AI agent then works without knowing the plan.

AI ToolBelt 1.1.0 adds Kanban boards to Visual Studio Code. A board is a file in your project. It has epics, stories, bugs and tasks in four columns, and you drag a card when its status changes.

Your AI agent can use the same board. Ask Claude Code to plan the checkout as cards, and it adds them. It can also move a card to review and write a comment. It does this through the VS Code bridge, the part of AI ToolBelt that connects the agent with your window. If you do not like a change, press Ctrl+Z in the board. This works until you reload or close the window.

You can hide a board from the tools of the agent with a switch. This is no protection, because the agent can still open the file itself.

AI ToolBelt is free and open source. It runs AI coding agents in a Docker container that sees only your workspace folder.
https://hardcodevibes.github.io/vscode-aitoolbelt/

It is part of HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```

### LinkedIn, example 2

```text
When you copy a long command from a terminal, you often get line breaks that do not belong there.

With AI ToolBelt 1.3.0, an AI agent can offer you a finished text for your clipboard, for example a command or a commit message. Visual Studio Code shows a small popup with the start of the text. Click Copy to take it, or Show Text to read all of it first. Nothing is copied without your click.

An agent can also open a text in a new editor, for example a SQL query with the right colors. There is no file until you save it. So you can read a draft without cleaning up your project later.

Both need the VS Code bridge. This is the part of AI ToolBelt that connects the agent in its container with your window.

AI ToolBelt is free and open source:
https://hardcodevibes.github.io/vscode-aitoolbelt/

It is part of the project HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```

### Bluesky, example 1

```text
You and your AI agent can now use the same Kanban board in VS Code. It adds cards, you drag them. Ctrl+Z also undoes its changes.

hardcodevibes.github.io/vscode-aitoolbelt/
Part of HardCodeVibes: hardcodevibes.github.io/

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```

### Bluesky, example 2

```text
Your AI agent can now offer you a command for the clipboard in VS Code. You click Copy, or you read it first.

hardcodevibes.github.io/vscode-aitoolbelt/
Part of HardCodeVibes: hardcodevibes.github.io/

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```

### Mastodon, example 1

```text
You can keep the plan of a project next to its code. AI ToolBelt 1.1.0 adds Kanban boards to VS Code. Each board is a JSON file. Claude Code, opencode and pi can add and move cards, and Ctrl+Z undoes that too.

MIT license: https://hardcodevibes.github.io/vscode-aitoolbelt/
Part of HardCodeVibes: https://hardcodevibes.github.io/

I made the video with AI help.

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```

### Mastodon, example 2

```text
Copying a long command from a terminal often adds line breaks. With AI ToolBelt 1.3.0 for VS Code, an AI agent can offer you the text. It is copied only when you click Copy. The agent does not learn if you did.

It is open source with the MIT license: https://hardcodevibes.github.io/vscode-aitoolbelt/
Part of HardCodeVibes: https://hardcodevibes.github.io/

I made the video with AI help.

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```

### Mastodon, example for a fix

This one is for v1.4.0 to v1.4.1. It has no video.

```text
Did your Python script in an API workflow stop at the time limit? A very long text in the answer could be the reason. An answer with one text of 5 MB took more than 10 seconds. With AI ToolBelt 1.4.1 for VS Code, it takes less than one second.

MIT license: https://hardcodevibes.github.io/vscode-aitoolbelt/
Part of HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #VSCode #ClaudeCode #VibeCoding #HardCodeVibes
```
