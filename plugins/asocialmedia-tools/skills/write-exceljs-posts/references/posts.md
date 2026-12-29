# Posts

Write each post for its network. Do not write one text in three lengths. The readers are JavaScript and TypeScript developers who read or
write Excel files, and many of them use the original exceljs. It must sound like a developer who tells a colleague about a bug and its fix.

## Rules

- Simple English: short sentences, common words, active voice, no idioms.
- Start with the problem that a reader can have. Then say what is right now, and since which version.
- Say only what facts.md proves. Say when the problem happens. Do not make it bigger than it is: most files do not have it.
- Do not invent a story, a customer or an experience of Marcel.
- Say that this is a maintained fork of exceljs. Be fair: never blame the original project or its maintainers, and never call it dead or
  abandoned. You may give the date of its last stable release, as `start` gives it.
- If the fix is based on a pull request of the original project, the LinkedIn post says so. Name and tag no person.
- **Nothing about security.** The fork has open security issues. Do not use words such as "secure" or "safe", and never write about these issues.
- Link https://github.com/HardCodeVibes/exceljs in each post.
- Say that the fork is part of the project HardCodeVibes, with its address https://hardcodevibes.github.io/. The word
  must be in the text. The hashtag and the address do not count.
- Have at least these hashtags: #OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes
- Say in each post that the fork can replace exceljs with an npm alias, so the imports in the code stay the same. Use the word "alias".
  This is proven and needs no entry in facts.md. Do not promise more: never say that everything else stays the same, too.
- Plain text only. The networks show Markdown marks as they are. So use no `**`, no backticks, no headings and no `[text](address)`.
- No placeholder text, also not in angle brackets.

| Network | File | Limit | Style |
| --- | --- | --- | --- |
| LinkedIn | LINKED-IN.md | 3,000 characters, aim for 600 to 1,200 | The first paragraph has at most 140 characters and works alone. Then the cause, the fix, the alias with the command `npm install exceljs@npm:@hardcodevibes/exceljs`, and that the fork is not affiliated with the original project. |
| Bluesky | BLUE-SKY.md | 300 characters with everything | One problem, personal and direct. The addresses may be without `https://` to save room. |
| Mastodon | MASTODON.md | 500 characters, each address counts as 23 | For people who like open source: MIT license, technical and honest. Exactly the five hashtags. |

**No @ on Mastodon:** never write `@hardcodevibes/exceljs` there, except in an address. Mastodon can read it as the name of an account.
So name the alias there only in words, without the command. Bluesky has no room for the command, so do the same there.

**The note about AI:** Fosstodon asks for a note when a picture was made with generative AI. So MASTODON.md has one short sentence
such as "I made the picture with AI help." The words "picture", "AI" and "made" must be in the same sentence. The other two posts do not
have it. Without a picture, leave it out.

## Typical signs of AI text

Look for these signs in each post, in the title of the picture and in the alt text, also after the skill humanizer. Write the sentence new when you find one.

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

The first three are for v5.0.1 to v5.0.2, the last one is for v5.0.5 to v5.0.6. They show the tone and the form. Do not copy their
sentences or their claims.

### LinkedIn

```text
A part number goes into an Excel file and comes back as a different one. exceljs shows no error.

It happens with texts like part_x0041_1. Excel files use codes such as _x0041_ for single characters, and this one means the letter A. exceljs 4.4.0 saves the text without marking it as normal text. When it loads the file again, you get partA1.

Version 5.0.2 of our maintained fork keeps the text as it is. Most files never have this problem. If you write IDs from other systems into Excel files, check yours.

To try the fork, install it with an npm alias. Your imports stay the same:
npm install exceljs@npm:@hardcodevibes/exceljs

The fix is based on a pull request of the original project. The fork is not affiliated with that project.
https://github.com/HardCodeVibes/exceljs

It is part of HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes
```

### Bluesky

```text
Save part_x0041_1 with exceljs, load it again, and you get partA1. No error. Our maintained fork keeps your text, and with an npm alias you keep your imports.

github.com/HardCodeVibes/exceljs
Part of HardCodeVibes: hardcodevibes.github.io/

#OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes
```

### Mastodon

```text
In Excel files, _x0041_ is a code for the letter A. So when you save the text part_x0041_1 with exceljs 4.4.0 and load it again, you get partA1. Version 5.0.2 of our maintained fork keeps the text.

You can install it with an npm alias and leave your imports as they are.

MIT license: https://github.com/HardCodeVibes/exceljs
Part of HardCodeVibes: https://hardcodevibes.github.io/

I made the picture with AI help.

#OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes
```

### Mastodon, without a picture

```text
Some programs, for example openpyxl, store the notes of an Excel sheet under other file names than Excel does. exceljs could not load such a workbook. Version 5.0.6 of our maintained fork finds the notes and loads it.

Install it with an npm alias, and you don't have to touch your imports.

MIT license: https://github.com/HardCodeVibes/exceljs
Part of HardCodeVibes: https://hardcodevibes.github.io/

#OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes
```
