// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The command line of the skill. It prints one JSON object for each command.
// It only reads from git and GitHub. It writes files below the session folder and the cache.

import { realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { loadConfig, PostsError, run as runProgram, stopPrograms } from './lib/base.mjs';
import { withLock } from './lib/lock.mjs';
import { compareTags, findRange, parseTag, readChanges, readTags, releases, shortTag } from './lib/range.mjs';
import { listScenes, prepareCopy, recordScenes } from './lib/recorder.mjs';
import { readRelease } from './lib/release.mjs';
import { createSession } from './lib/session.mjs';
import { checkTexts } from './lib/texts.mjs';
import { checkInstall, findPrograms, installPrograms } from './lib/tools.mjs';
import { checkVideo, renderStills, renderVideo } from './lib/video.mjs';

// The range and the changes come first, so a wrong call creates no folder.
async function start({ config, run, now, fetch, values, positionals }) {
  const git = { run, repoDir: config.repoDir };
  const tags = await readTags(git);
  const { from, to } = findRange(tags, positionals);
  const [changes, release] = await Promise.all([
    readChanges({ ...git, from, to }),
    readRelease({ config, tag: to, fetch }),
  ]);
  const names = { from: shortTag(from), to: shortTag(to) };
  const folder = await createSession({ config, ...names, now: now(), folder: values.folder });
  const videoPossible = compareTags(to, config.oldestVideoTag) >= 0;
  return { from, to, tags: releases(tags), videoPossible, folder, release, ...changes };
}

function readTag(text) {
  const tag = parseTag(text ?? '');
  if (!tag) throw new PostsError('usage', 'Give a git tag such as webui-v1.2.3 first.');
  return tag;
}

// The first call can take up to an hour. Later calls use the same copy and tools.
async function setup({ config, run, positionals }) {
  if (positionals.length !== 1) throw new PostsError('usage', 'Use: setup TAG');
  const tag = readTag(positionals[0]);
  return withLock(config, async () => {
    await checkInstall({ config });
    const copy = await prepareCopy({ run, config, tag });
    await installPrograms({ run, config, copy });
    return { tag, copy, scenes: await listScenes(copy, config) };
  });
}

async function record({ config, run, openBrowser, positionals }) {
  const [text, ...ids] = positionals;
  if (ids.length === 0) throw new PostsError('usage', 'Use: record TAG SCENE...');
  const tag = readTag(text);
  return withLock(config, async () => {
    await prepareCopy({ run, config, tag });
    return { tag, recordings: await recordScenes({ run, config, tag, ids, openBrowser }) };
  });
}

async function readFolder(positionals, usage) {
  if (positionals.length !== 1) throw new PostsError('usage', `Use: ${usage}`);
  const [folder] = positionals;
  const stats = await stat(folder).catch(() => null);
  if (!stats?.isDirectory()) {
    throw new PostsError('no-folder', `There is no folder ${folder}.`, { folder });
  }
  return resolve(folder);
}

// The moments of the option --at, for example "1,2.5". Without it, the script chooses them.
function readTimes(text) {
  if (text === undefined) return undefined;
  const times = text.split(',').map((part) => (part.trim() ? Number(part) : NaN));
  if (times.every((time) => time >= 0)) return times;
  throw new PostsError('usage', 'Give seconds after --at, for example --at 1,2.5.');
}

async function stills({ config, openBrowser, values, positionals }) {
  const folder = await readFolder(positionals, 'stills FOLDER [--at 1,2.5]');
  const times = readTimes(values.at);
  return withLock(config, async () => {
    const programs = await findPrograms({ config });
    const sheet = await renderStills({ folder, config, programs, times, openBrowser });
    return { sheet, pictures: dirname(sheet) };
  });
}

async function render({ config, run, now, openBrowser, positionals }) {
  const folder = await readFolder(positionals, 'render FOLDER');
  return withLock(config, async () => {
    const programs = await findPrograms({ config });
    return renderVideo({ folder, config, programs, run, now, openBrowser });
  });
}

// Problems of the files are a normal result. Only a missing folder is an error.
async function check({ config, run, values, positionals }) {
  const folder = await readFolder(positionals, 'check FOLDER [--no-news]');
  const noNews = values['no-news'];
  const { problems, warnings } = await checkTexts(folder, { config, noNews });
  if (noNews) return { problems, warnings };
  return { problems: [...problems, ...(await checkVideo(folder, { config, run }))], warnings };
}

// Each command gets the context with config, run, now, fetch, openBrowser, values and positionals.
const COMMANDS = {
  start: { run: start, options: { folder: { type: 'string' } } },
  setup: { run: setup, options: {} },
  record: { run: record, options: {} },
  stills: { run: stills, options: { at: { type: 'string' } } },
  render: { run: render, options: {} },
  check: { run: check, options: { 'no-news': { type: 'boolean' } } },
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
      // Only tests have their own browser.
      openBrowser: deps.openBrowser,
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
