# Demo and picture

The picture shows a part of demo.cjs and what it really printed, with an old and a new version. You choose the code and the title. You cannot
change the output.

## demo.cjs

- Load the package with `require('exceljs')`. The script puts the right version there, also for the fork.
- Keep it short. Create the input in the demo. Use no network, no files of this computer and no other packages. `jszip` is there, because
  exceljs needs it. It helps when the problem is in a file of another program.
- Use made-up data that looks like normal work: part numbers, prices, dates. No real names.
- Print only the value that shows the problem. No times, no random values, no paths.
- Put the lines for the picture between `// show:start` and `// show:end`. The code around them prepares the input.
- The shown code must show the cause of the problem. If you leave out something important, for example a changed file, say it in a
  comment in the shown code.
- An error with the old version is a good result. Do not catch it: the script shows its name and message.
- With the new version, the demo must end without an error. If the fix is a clear error message, catch the error and print its message.
- An old version that hangs (30 seconds), needs too much memory (512 MB) or ends without printing anything is a result, too. The script writes
  a fixed sentence for it. The last case happens when the demo waits for a promise that never gets a result.
- If a version can print an empty text, print the value with `JSON.stringify`, so people can see it.

## picture.json

| Field | Value |
| --- | --- |
| `title` | A list of 1 or 2 lines with at most 24 characters each. Say what is better now, in the words of a user. |
| `lines` | Optional: `before` and `after`, each a list of line numbers of the output, from 1. Use it for long output. Gaps are shown as `...`. |

| Part | Limit |
| --- | --- |
| Shown code | 8 lines with 48 characters |
| Output of each version | 4 rows with 48 characters. A longer line needs more rows. |

Two results with at most 2 rows and 24 characters get large letters. Try to reach this.

The script adds everything else: versions, the words "Before" and "After", the address and the project.
The picture also shows how to keep the imports: `npm install exceljs@npm:@hardcodevibes/exceljs`. The script adds this line.
The picture shows the short links `kloubi-l.ink/exceljs` and `kloubi-l.ink/hardcodevibes`. They come from `pictureUrls` in
`config.json`. Only the picture has short links. The posts keep the long addresses.

## Example

This demo is for v5.0.1 to v5.0.2. The original prints `partA1`, the fork prints `part_x0041_1`.

```js
const ExcelJS = require('exceljs');

async function main() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Parts');
  // show:start
  sheet.getCell('A1').value = 'part_x0041_1';

  const file = await workbook.xlsx.writeBuffer();
  await workbook.xlsx.load(file);

  const loaded = workbook.getWorksheet('Parts');
  console.log(loaded.getCell('A1').value);
  // show:end
}

main();
```

```json
{ "title": ["Your part numbers", "stay as they are"] }
```
