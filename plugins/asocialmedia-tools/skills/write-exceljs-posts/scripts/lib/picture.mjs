// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The before/after picture: checks its plan, draws it with a browser, and checks the finished file.

import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PostsError } from './base.mjs';
import { DEMO, hashOf, readOptional, RESULT } from './demo.mjs';
import { fileStamp } from './session.mjs';
import { aliasCommand, finding } from './texts.mjs';

const PICTURE = 'picture.json';
const PICTURE_END = '_exceljs.png';
// For messages when there is no picture yet.
const ANY_PICTURE = `<YYYYMMDDhhmmss>${PICTURE_END}`;
const PAGE = fileURLToPath(new URL('../../picture/', import.meta.url));
// The page in its own pixels. The picture has twice as many.
const SIZE = { width: 1080, height: 1350 };
const SCALE = 2;
const MAX_BYTES = 1_000_000;
// The most lines, and the most characters of a line.
const LIMITS = { title: [2, 24], code: [8, 48], rows: [4, 48] };
const LEFT_OUT = '...';
const PLAYWRIGHT = 'playwright-core@1.66.1';

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// Breaks a long line after a space when there is a good one. No character gets lost.
function wrap(line, max) {
  const rows = [];
  let rest = line;
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max - 1) + 1;
    const end = space > max / 2 ? space : max;
    rows.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...rows, rest];
}

// numbers are the chosen lines of the output, from 1. Each gap gets one row.
function chooseLines(text, numbers) {
  const lines = text.split('\n');
  if (numbers === undefined) return lines;
  const isGood =
    Array.isArray(numbers) &&
    numbers.length > 0 &&
    numbers.every(
      (number, index) =>
        Number.isInteger(number) && number > (numbers[index - 1] ?? 0) && number <= lines.length,
    );
  if (!isGood) return null;
  const rows = [];
  let next = 1;
  for (const number of numbers) {
    if (number > next) rows.push(LEFT_OUT);
    rows.push(lines[number - 1]);
    next = number + 1;
  }
  return next <= lines.length ? [...rows, LEFT_OUT] : rows;
}

const withoutScheme = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

// The agent chooses only the title and the lines. Everything else comes from the measured result.
export function buildPicture(picture, result, config) {
  const problems = [];
  const problem = (rule, message, value) => problems.push(finding(PICTURE, rule, message, value));
  const plan = isObject(picture) ? picture : {};
  const lines = isObject(plan.lines) ? plan.lines : {};
  const checkFields = (object, known) => {
    for (const name of Object.keys(object).filter((key) => !known.includes(key))) {
      problem('field', `The field "${name}" is unknown. Use: ${known.join(', ')}.`, name);
    }
  };
  const isTooLong = (texts, [count, length]) =>
    texts.length > count || texts.some((text) => text.length > length);

  checkFields(plan, ['title', 'lines']);
  checkFields(lines, ['before', 'after']);
  const title = Array.isArray(plan.title) ? plan.title : [];
  const isTitle = title.length > 0 && title.every((text) => typeof text === 'string' && text.trim());
  if (!isTitle || isTooLong(title, LIMITS.title)) {
    const [count, length] = LIMITS.title;
    problem('title', `title is a list of 1 or ${count} texts with at most ${length} characters each.`, plan.title);
  }
  if (isTooLong(result.code, LIMITS.code)) {
    const [count, length] = LIMITS.code;
    const message = `The shown code in ${DEMO} has at most ${count} lines with ${length} characters each.`;
    const long = result.code.filter((line) => line.length > length);
    problem('code', message, long.length > 0 ? long : result.code.length);
  }
  const part = (name) => {
    const { package: packageName, version, text } = result[name];
    const label = `${packageName} ${version}`;
    const chosen = chooseLines(text, lines[name]);
    if (!chosen) {
      const message = `lines.${name} is a list of line numbers of the output, from 1, in their order.`;
      problem('lines', message, lines[name]);
      return { label, rows: [] };
    }
    const [count, length] = LIMITS.rows;
    const rows = chosen.flatMap((line) => wrap(line, length));
    if (rows.length > count) {
      const message = `The output "${name}" needs more than ${count} rows. Print less, or choose lines with lines.${name}.`;
      problem('rows', message, rows.length);
    }
    return { label, rows };
  };
  const data = {
    title,
    code: result.code,
    before: part('before'),
    after: part('after'),
    alias: { label: 'Keep your imports:', command: aliasCommand(config) },
    address: withoutScheme(config.pictureUrls.product),
    project: `Part of ${config.projectName}\n${withoutScheme(config.pictureUrls.project)}`,
  };
  return { problems, data };
}

// Gives the result when it belongs to the demo of the session, else null.
async function readResult(folder) {
  const [demo, text] = await Promise.all([DEMO, RESULT].map((name) => readOptional(join(folder, name))));
  if (demo === null || text === null) return null;
  const result = JSON.parse(text);
  return result.demo === hashOf(demo) ? result : null;
}

async function readPlan(folder) {
  const text = await readOptional(join(folder, PICTURE));
  if (text === null) {
    return { problems: [finding(PICTURE, 'missing-file', `The file ${PICTURE} is missing.`)] };
  }
  try {
    return { plan: JSON.parse(text), problems: [] };
  } catch (error) {
    return { problems: [finding(PICTURE, 'json', `This is no valid JSON: ${error.message}`)] };
  }
}

async function findBrowsers(folder) {
  if (!existsSync(folder)) return [];
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name === 'chrome-headless-shell')
    .map((entry) => join(entry.parentPath, entry.name));
}

async function installBrowser({ run, folder }) {
  const args = ['--yes', PLAYWRIGHT, 'install', 'chromium-headless-shell'];
  const options = { env: { PLAYWRIGHT_BROWSERS_PATH: folder }, timeoutMs: 10 * 60_000 };
  const { stdout, stderr } = await run('npx', args, options);
  return `${stdout}\n${stderr}`;
}

// Starts the first browser that works. It draws the page once and prints it.
async function startBrowser({ run, config, args }) {
  const libraries = await readOptional(join(config.demosDir, 'system', 'ready'));
  const paths = [libraries?.trim(), process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');
  const env = paths ? { LD_LIBRARY_PATH: paths } : {};
  const outputs = [];
  const tryAll = async (files) => {
    for (const file of files) {
      const { code, stdout, stderr } = await run(file, args, { env });
      if (code === 0) return stdout;
      outputs.push(stderr);
    }
    return null;
  };
  const own = join(config.cacheDir, 'browsers');
  for (const folder of [join(config.demosDir, 'browsers'), config.browsersDir, own]) {
    const page = await tryAll(await findBrowsers(folder));
    if (page !== null) return page;
  }
  if (outputs.length === 0) {
    outputs.push(await installBrowser({ run, folder: own }));
    const page = await tryAll(await findBrowsers(own));
    if (page !== null) return page;
  }
  const message =
    'No browser starts, so there is no picture. When system libraries are missing, the command setup of the skill write-aitoolbelt-posts installs them.';
  throw new PostsError('no-browser', message, { output: outputs.join('\n').trim().slice(-4000) });
}

// Gives the names of the pictures in the folder. The newest one is the last one.
async function pictureNames(folder) {
  const names = await readdir(folder);
  return names
    .filter((name) => name.endsWith(PICTURE_END) && /^\d{14}$/.test(name.slice(0, -PICTURE_END.length)))
    .sort();
}

// The old picture stays until the new one is complete.
export async function drawPicture({ folder, config, run, now }) {
  const result = await readResult(folder);
  if (!result) {
    const message = `There is no ${RESULT} that belongs to ${DEMO}. Run the command demo first.`;
    throw new PostsError('no-result', message, { folder });
  }
  const { plan, problems } = await readPlan(folder);
  const built = problems.length > 0 ? { problems } : buildPicture(plan, result, config);
  if (built.problems.length > 0) {
    throw new PostsError('picture', 'The picture has problems. Fix them first.', { problems: built.problems });
  }

  const work = join(config.cacheDir, 'work', 'picture');
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  await cp(PAGE, work, { recursive: true });
  await writeFile(join(work, 'data.js'), `window.data = ${JSON.stringify(built.data)};\n`);
  const drawn = join(work, 'new.png');
  const page = await startBrowser({
    run,
    config,
    args: [
      ...['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb'],
      ...[`--force-device-scale-factor=${SCALE}`, `--window-size=${SIZE.width},${SIZE.height}`],
      ...['--allow-file-access-from-files', '--virtual-time-budget=5000'],
      ...[`--screenshot=${drawn}`, '--dump-dom', pathToFileURL(join(work, 'picture.html')).href],
    ],
  });
  const state = /<body[^>]* data-state="([^"]*)"/.exec(page)?.[1];
  if (!state || !existsSync(drawn)) {
    throw new PostsError('draw-failed', 'The browser did not finish the picture.', { output: page.slice(-4000) });
  }
  if (state !== 'ok') {
    const parts = state.split(' ');
    throw new PostsError('does-not-fit', `These parts are too large: ${parts.join(', ')}. Make the texts shorter.`, { parts });
  }

  const name = fileStamp(now()) + PICTURE_END;
  const temporary = join(folder, 'new.png');
  await cp(drawn, temporary);
  await rename(temporary, join(folder, name));
  for (const other of await pictureNames(folder)) {
    if (other !== name) await rm(join(folder, other), { force: true });
  }
  return { picture: join(folder, name) };
}

// Gives the problems of the plan and of the picture. Without picture.json, there is no picture.
export async function checkPicture(folder, { config }) {
  if (!existsSync(join(folder, PICTURE))) return [];
  const { plan, problems } = await readPlan(folder);
  const result = await readResult(folder);
  if (result && problems.length === 0) problems.push(...buildPicture(plan, result, config).problems);
  const name = (await pictureNames(folder)).at(-1);
  if (!name) {
    return [...problems, finding(ANY_PICTURE, 'missing-file', `The file ${ANY_PICTURE} is missing.`)];
  }
  const file = await readFile(join(folder, name));
  const [width, height] = file.length < 24 ? [0, 0] : [file.readUInt32BE(16), file.readUInt32BE(20)];
  if (width !== SIZE.width * SCALE || height !== SIZE.height * SCALE) {
    const message = `The picture must have ${SIZE.width * SCALE} x ${SIZE.height * SCALE} pixels.`;
    problems.push(finding(name, 'size', message, `${width} x ${height}`));
  }
  if (file.length >= MAX_BYTES) {
    problems.push(finding(name, 'bytes', `The picture must be smaller than ${MAX_BYTES} bytes.`, file.length));
  }
  if (!result) {
    const message = `${RESULT} is missing or does not belong to ${DEMO}. Run the commands demo and picture again.`;
    problems.push(finding(name, 'outdated', message));
  } else {
    const time = async (entry) => (await stat(join(folder, entry))).mtimeMs;
    const made = await time(name);
    const sources = [DEMO, RESULT, PICTURE];
    const times = await Promise.all(sources.map(time));
    const newer = sources.filter((_, index) => times[index] > made);
    if (newer.length > 0) {
      const message = `The picture is older than ${newer.join(', ')}. Run the command picture again.`;
      problems.push(finding(name, 'outdated', message));
    }
  }
  return problems;
}
