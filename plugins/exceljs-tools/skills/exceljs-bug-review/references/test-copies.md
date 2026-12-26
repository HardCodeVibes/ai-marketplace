# Test copies

All copies are below ~/.cache/exceljs-bug-review/NUMBER:

| Folder | Content |
| --- | --- |
| `main` | hcv-main |
| `pr-PULL` | hcv-main with one pull request |
| `fix` | the working tree with your fix |
| `exceljs-VERSION` | a published version of the original exceljs |

They have no node_modules from macOS. They also have no .git, so git commands in a copy do not reach the real repository.
But a copy is no sandbox: code of a pull request runs as your user and can change every file that you can change. This is one
more reason to read the diff first.

Put `cd FOLDER &&` in front of every npm and npx command, in the same command. A shell can keep or reset the folder
between two calls. In the wrong folder, `npm test` would build in /workspace/exceljs with node_modules from macOS.

Each block empties the folder first, so no file of an older state stays. It keeps node_modules. `npm ci` is needed the
first time, after a change of the dependencies, and always in `pr-PULL`.

## hcv-main

It does not depend on the current branch:

```sh
COPY=~/.cache/exceljs-bug-review/NUMBER/main
mkdir -p "$COPY" && find "$COPY" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
git -C /workspace/exceljs archive hcv-main | tar -x -C "$COPY"
cd ~/.cache/exceljs-bug-review/NUMBER/main && npm ci --ignore-scripts
```

To see since which version a part is fixed, make a copy of an older version of the fork: use its tag, for example `v5.0.2`,
in place of `hcv-main`, and an own folder.

## Your fix

Run it again after each change:

```sh
COPY=~/.cache/exceljs-bug-review/NUMBER/fix
mkdir -p "$COPY" && find "$COPY" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
tar -C /workspace/exceljs --exclude=./node_modules --exclude=./.git -cf - . | tar -x -C "$COPY"
cd ~/.cache/exceljs-bug-review/NUMBER/fix && npm ci --ignore-scripts
```

## A pull request

1. Fill the folder with hcv-main and get the diff. Read the diff in full before you go on:

   ```sh
   COPY=~/.cache/exceljs-bug-review/NUMBER/pr-PULL
   mkdir -p "$COPY" && find "$COPY" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
   git -C /workspace/exceljs archive hcv-main | tar -x -C "$COPY"
   curl -fsSL https://github.com/exceljs/exceljs/pull/PULL.diff -o ~/.cache/exceljs-bug-review/NUMBER/PULL.diff
   ```

2. Apply it. Run this command alone, so that you see its exit code. Only 0 means that every part fits:

   ```sh
   patch -p1 -d ~/.cache/exceljs-bug-review/NUMBER/pr-PULL < ~/.cache/exceljs-bug-review/NUMBER/PULL.diff
   ```

3. Look for the files that `patch` left. A .rej file has the parts that do not fit, for example because hcv-main is newer.
   An .orig file is only the old state of a file:

   ```sh
   find ~/.cache/exceljs-bug-review/NUMBER/pr-PULL -name node_modules -prune -o -type f '(' -name '*.rej' -o -name '*.orig' ')' -print
   ```

   Take over each part of a .rej file by hand in the copy, and say so in the assessment. Then delete the .rej and .orig
   files.
4. Look for binary files such as .xlsx. Exit code 1 only means that there are none:

   ```sh
   grep -a '^Binary files' ~/.cache/exceljs-bug-review/NUMBER/PULL.diff
   ```

   The diff does not have their content, and `patch` gives no error for them. Without them, the tests of the pull request
   fail for a false reason. Download each file that `grep` shows after `and b/`. This needs no login.

   The author of the pull request chose the file names, so check each name first. Use it only if it has only A-Z a-z 0-9 . _ / -
   and no `..` part. For every other name, also a name that git shows in double quotes, do not download it. Show the name to
   Marcel and ask. Keep the single quotes, and keep `~/` outside of them:

   ```sh
   curl -fsSL --create-dirs 'https://raw.githubusercontent.com/exceljs/exceljs/refs/pull/PULL/head/PATH' -o ~/'.cache/exceljs-bug-review/NUMBER/pr-PULL/PATH'
   ```

   If the line ends with `and /dev/null differ`, the pull request deletes the file. Check the name after `a/` in the same way,
   then delete the file in the copy.
5. If the diff changes package.json or package-lock.json, look at each new package. Only then install:

   ```sh
   cd ~/.cache/exceljs-bug-review/NUMBER/pr-PULL && npm ci --ignore-scripts
   ```

## A published version of exceljs

VERSION is the version in the issue, for example 4.4.0. It comes from GitHub: use it only if it has only a-z 0-9 . and -.
The block takes the package from npm and runs no install script. It uses the packages of `main`, so make that copy first:

```sh
COPY=~/.cache/exceljs-bug-review/NUMBER/exceljs-VERSION
mkdir -p "$COPY" && find "$COPY" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
curl -fsSL 'https://registry.npmjs.org/exceljs/-/exceljs-VERSION.tgz' | tar -xz --strip-components=1 -C "$COPY"
ln -sfn ../main/node_modules "$COPY/node_modules"
```

The packages of `main` can be newer than the ones that this version wants. If this can change the result, say so.

## Own scripts

Put them into WORK. Let the script take the folder of the copy as its argument and load it with
`require(process.argv[2])`. So one script runs on every copy:

```sh
node WORK/repro.js ~/.cache/exceljs-bug-review/NUMBER/main
```

## Tests

The output is long and would be cut. So send it to a file in WORK, look at the exit code, and read the end with
`tail -n 60`. This works for every copy:

```sh
cd ~/.cache/exceljs-bug-review/NUMBER/main && npm test > WORK/main-test.log 2>&1; echo "exit code: $?"
```

`npm test` runs five parts and stops at the first one that fails. The parts after it did not run then. So run the parts one
by one when `npm test` fails, for example in the copy of a pull request. The build comes first:

```sh
cd ~/.cache/exceljs-bug-review/NUMBER/pr-PULL && npm run build > WORK/pr-PULL-build.log 2>&1; echo "exit code: $?"
cd ~/.cache/exceljs-bug-review/NUMBER/pr-PULL && npm run test:unit > WORK/pr-PULL-unit.log 2>&1; echo "exit code: $?"
cd ~/.cache/exceljs-bug-review/NUMBER/pr-PULL && npm run test:integration > WORK/pr-PULL-integration.log 2>&1; echo "exit code: $?"
cd ~/.cache/exceljs-bug-review/NUMBER/pr-PULL && npm run test:end-to-end > WORK/pr-PULL-end-to-end.log 2>&1; echo "exit code: $?"
cd ~/.cache/exceljs-bug-review/NUMBER/pr-PULL && npm run test:jasmine > WORK/pr-PULL-browser.log 2>&1; echo "exit code: $?"
```

The last part is the browser test. It needs Chrome (see step 6 of `need-push` in SKILL.md).

A single test file. Check the file name first if it comes from a pull request. Tests in spec/unit also need
`--require spec/config/setup-unit`:

```sh
cd ~/.cache/exceljs-bug-review/NUMBER/fix && npx mocha --require spec/config/setup 'spec/integration/FILE.spec.js'
```
