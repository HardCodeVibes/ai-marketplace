// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The command line of the skill. It prints one JSON object for each command.
// It only reads from git. It writes files below the session folder and the cache.

import { realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { loadConfig, PostsError, run as runProgram, stopPrograms } from './lib/base.mjs';
import { measureDemo } from './lib/demo.mjs';
import { withLock } from './lib/lock.mjs';
import { readRegistry } from './lib/npm.mjs';
import { checkPicture, drawPicture } from './lib/picture.mjs';
import { findRange, parseTag, readChanges, readTags } from './lib/range.mjs';
import { createSession } from './lib/session.mjs';
import { checkTexts } from './lib/texts.mjs';

// The range and the changes come first, so a wrong call creates no folder.
async function start({ config, run, now, fetch, values, positionals }) {
  const git = { run, repoDir: config.repoDir };
  const { from, to } = findRange(await readTags(git), positionals);
  const [changes, npm] = await Promise.all([
    readChanges({ ...git, from, to }),
    readRegistry({ config, from, to, fetch }),
  ]);
  const folder = await createSession({ config, from, to, now: now(), folder: values.folder });
  return { from, to, folder, npm, ...changes };
}

async function readFolder(folder) {
  const stats = await stat(folder).catch(() => null);
  if (!stats?.isDirectory()) {
    throw new PostsError('no-folder', `There is no folder ${folder}.`, { folder });
  }
  return resolve(folder);
}

async function demo({ config, run, positionals }) {
  const [path, ...tags] = positionals;
  const [from, to] = tags.map(parseTag);
  if (tags.length !== 2 || !from || !to) {
    throw new PostsError('usage', 'Use: demo FOLDER FROM TO');
  }
  const folder = await readFolder(path);
  return withLock(config, () => measureDemo({ run, config, folder, from, to }));
}

async function picture({ config, run, now, positionals }) {
  if (positionals.length !== 1) throw new PostsError('usage', 'Use: picture FOLDER');
  const folder = await readFolder(positionals[0]);
  return withLock(config, () => drawPicture({ folder, config, run, now }));
}

// Problems of the files are a normal result. Only a missing folder is an error.
async function check({ config, positionals }) {
  if (positionals.length !== 1) throw new PostsError('usage', 'Use: check FOLDER');
  const folder = await readFolder(positionals[0]);
  const { problems, warnings } = await checkTexts(folder, { config });
  return { problems: [...problems, ...(await checkPicture(folder, { config }))], warnings };
}

// Each command gets the context with config, run, now, fetch, values and positionals.
const COMMANDS = {
  start: { run: start, options: { folder: { type: 'string' } } },
  demo: { run: demo, options: {} },
  picture: { run: picture, options: {} },
  check: { run: check, options: {} },
};

function parseCommand(argv) {
  const [name, ...rest] = argv;
  if (!Object.hasOwn(COMMANDS, name ?? '')) {
    throw new PostsError('usage', `Use one of these commands: ${Object.keys(COMMANDS).join(', ')}.`);
  }
  const command = COMMANDS[name];
  try {
    const parsed = parseArgs({ args: rest, options: command.options, allowPositionals: true });
    return { command, ...parsed };
  } catch (error) {
    // The message is about the arguments only.
    throw new PostsError('usage', error.message);
  }
}

function failure(error) {
  if (error instanceof PostsError) {
    const { code, message, details = {} } = error;
    return { ok: false, code, message, details };
  }
  const message = `An unexpected error stopped the command: ${error?.message ?? error}`;
  return { ok: false, code: 'internal', message, details: {} };
}

// Gives the exit code: 0 for success, 1 for an error.
export async function main(args, deps = {}) {
  const write = deps.write ?? ((chunk) => process.stdout.write(chunk));
  let output;
  try {
    const { command, values, positionals } = parseCommand(args);
    const context = {
      config: deps.config ?? (await loadConfig()),
      run: deps.run ?? runProgram,
      now: deps.now ?? (() => new Date()),
      fetch: deps.fetch ?? globalThis.fetch,
      values,
      positionals,
    };
    output = { ok: true, ...(await command.run(context)) };
  } catch (error) {
    output = failure(error);
  }
  write(`${JSON.stringify(output, null, 2)}\n`);
  return output.ok ? 0 : 1;
}

// The skill folder can be a symbolic link, so compare the real paths.
function isStartedDirectly() {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isStartedDirectly()) {
  // The command ends with an error after its program is gone. So the lock goes away, too.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stopPrograms);
  process.exitCode = await main(process.argv.slice(2));
}
