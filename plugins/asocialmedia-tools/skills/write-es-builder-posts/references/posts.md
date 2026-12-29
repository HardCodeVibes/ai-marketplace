# Posts

Write each post for its network. Do not write one text in three lengths. The readers are people with a Raspberry Pi who like old
games, and developers who like to build things themselves. Many never heard of the project. It must sound like a developer who tells a
friend what is new.

## Rules

- Simple English: short sentences, common words, active voice, no idioms.
- **Compact: short points with "•", not paragraphs.** Marcel does not want prose. Two to four points are enough.
- Use this order:
  1. What is new, in one sentence that also says what EmuStation Builder is.
  2. The points: what a person can do now.
  3. How to get it: "Install the update in the web UI." or "Build a new image." When a post has changes of both kinds, say it for each one.
  4. The limits, and that no games are included.
- When the range starts at webui-v1.0.0, LinkedIn also says that an older image needs the first update over SSH, or a new image.
- Say only what facts.md proves. Give no numbers without a source, and no "game changer" language.
- "Runs on a real Raspberry Pi 4" is true for the project. For a new change, do not say that it was tested on a Pi, unless Marcel told you so.
- LinkedIn and Mastodon say that no games are included. Bluesky says it when there is room.
- Never name a commercial game. Names of consoles are fine.
- Do not invent a story, a user or an experience of Marcel.
- No word about buying something. Fosstodon forbids commercial promotion, and the project is free.
- Link https://hardcodevibes.github.io/es-builder/ in each post. The short links are only for the video.
- Say that it is part of the project HardCodeVibes, with its address https://hardcodevibes.github.io/. The word
  must be in the text. The hashtag and the address do not count.
- Use these hashtags: #OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes
- Plain text only. The networks show Markdown marks as they are. So use no `**`, no backticks, no headings and no `[text](address)`. The
  sign "•" is fine.
- No placeholder text, also not in angle brackets.

| Network | File | Limit | Style |
| --- | --- | --- | --- |
| LinkedIn | LINKED-IN.md | 3,000 characters, aim for 600 to 1,200 with the addresses and hashtags | The first paragraph has at most 140 characters and must work alone, because LinkedIn hides the rest behind "see more". |
| Bluesky | BLUE-SKY.md | 300 characters with everything | One idea, personal and direct. The addresses may be without `https://` to save room. They and the hashtags need about 140 characters. |
| Mastodon | MASTODON.md | 500 characters, each link counts as 23 | For people of fosstodon.org: open source, license AGPL-3.0, honest about what it does. Exactly the five hashtags, because the server does not want too many. |

**The note about AI:** Fosstodon asks for a note when a video was made with generative AI. So MASTODON.md has one short sentence
such as "I made the video with AI help." The words "video", "AI" and "made" must be in the same sentence. The other two posts do not
have it. Without a video, leave it out.

## A range with only fixes

- Say who had the problem and when. Then say what is better now.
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

The first three are for webui-v1.0.0 to webui-v1.1.0, with a video. They show the tone and the form. Do not copy their sentences or
their claims.

### LinkedIn, example

```text
EmuStation Builder turns a Raspberry Pi 4 into a retro game console. Version 1.1.0 makes it easier to manage your games.

New in the web UI:

• The dashboard says "Ready to play", or it tells you what is missing. That can be a BIOS file or a controller.
• The list of games shows the cover art, if you scraped it.
• You can select several games and delete them together. Nothing is gone until you click Apply, and there is an Undo button.
• After an upload, you see how many files are ready and how many need a decision.

How to get it: install the update in the web UI. If your image cannot install updates yet, it needs one step over SSH first, or a new image.

No games are included. You bring your own.

It is free and open source:
https://hardcodevibes.github.io/es-builder/

Part of my project HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes
```

### Bluesky, example

```text
My retro console for the Raspberry Pi 4 now tells you if you can play, or what is missing.

• Update: in the web UI
• Bring your own games

hardcodevibes.github.io/es-builder/
HardCodeVibes: hardcodevibes.github.io/

#OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes
```

### Mastodon, example

```text
EmuStation Builder makes a retro console from a Raspberry Pi 4. New in 1.1.0:

• The dashboard shows if you can play, or what is missing
• Cover art in the list of games
• Delete several games at once, with Undo

Install the update in the web UI. No games are included.

AGPL-3.0: https://hardcodevibes.github.io/es-builder/
Part of HardCodeVibes: https://hardcodevibes.github.io/

I made the video with AI help.

#OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes
```

### Mastodon, example for a fix

This one is made up and shows only the form. It has no video.

```text
Did your upload stop when your phone went to sleep? EmuStation Builder makes a retro console from a Raspberry Pi 4, and its web UI now goes on with the upload.

• Who had it: people who upload big files from a phone
• How to get it: install the update in the web UI

No games are included. AGPL-3.0: https://hardcodevibes.github.io/es-builder/
Part of HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes
```
