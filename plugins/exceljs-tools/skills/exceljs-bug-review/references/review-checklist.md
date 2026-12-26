# Review checklist

For agents without the skill `code-review`. Read the full diff (`git diff` and new files), then check each point. Give each
finding a file, a line, a reason and a proposal. Do not change the code before Marcel decides.

## Result

- The fix solves the whole problem of the issue, not only the example in it.
- The result is right for empty, missing, very long and unusual values.
- Old files and old calls still give the same result.

## Side effects

- Reading and writing are both right. A file that is read and written again keeps its data.
- The streaming reader and the streaming writer have the same fix, if they have the same problem.
- XML elements and attributes have the order of the schema (ECMA-376). Excel repairs or refuses other files.
- Special characters are escaped once, not twice.
- Large files do not get much slower and do not need much more memory.

## Types

- index.d.ts fits the new behavior, options and return values.

## Tests

- At least one new test fails without the fix. Try it in a test copy.
- The tests check the result, not only that no error comes.
- The tests cover the normal way and the streaming way, if both change.

## Version and scope

- package.json and package-lock.json have the same new version.
- The diff has no unrelated changes, no debug output and no generated files.
- Code comments and test names are in Simple English.
