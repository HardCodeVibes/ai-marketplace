// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Makes a copy of AI ToolBelt in the cache, changes its recorder and records demo scenes there.
// The project itself is only read.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostsError, runStep } from './base.mjs';
import { compareTags } from './range.mjs';
import { findPrograms, makeSheet } from './tools.mjs';

const MINUTE = 60_000;
const DEMOS = 'scripts/demos';
const RUNNER = fileURLToPath(new URL('../../recorder/run.ts', import.meta.url));

// The recorder of AI ToolBelt makes small GIF files with a drawn pointer. The film needs sharp
// pictures without the pointer, and a list of what the pointer does: the film draws its own one.
export const PATCHES = {
  [`${DEMOS}/lib/record.ts`]: [
    {
      find: "const root = path.join(CACHE, 'work', id);",
      replace: "const root = path.join(process.env['POSTS_OUT'] ?? path.join(CACHE, 'work'), id);",
    },
    {
      find: "'--disable-lcd-text'],",
      replace: "'--disable-lcd-text', '--force-device-scale-factor=2'],",
    },
    {
      find: 'browser.newContext({ viewport: scene.window })',
      replace: 'browser.newContext({ viewport: scene.window, deviceScaleFactor: 2 })',
    },
    {
      find: '      return planFrames(frames, cuts, end);',
      replace: `      // Clicks of the preparation come before the start. Their time is far after the end.
      const events = stage.events.filter(({ t }) => t <= end);
      const recording = { window: scene.window, end, cuts, frames, events };
      await writeFile(path.join(root, 'raw.json'), JSON.stringify(recording));
      return planFrames(frames, cuts, end);`,
    },
  ],
  [`${DEMOS}/lib/stage.ts`]: [
    {
      find: "'position:fixed;left:-20px;",
      replace: "'opacity:0;position:fixed;left:-20px;",
    },
    {
      find: '  private position = { x: 0, y: 0 };\n',
      replace:
        '  private position = { x: 0, y: 0 };\n  readonly events: ({ t: number } & Record<string, unknown>)[] = [];\n',
    },
    {
      find: ".padStart(5, '0')}.png`",
      replace: ".padStart(5, '0')}.jpg`",
    },
    {
      find: "{ format: 'png', everyNthFrame: 1 }",
      replace:
        "{ format: 'jpeg', quality: 96, everyNthFrame: 1, maxWidth: 1920, maxHeight: 1080 }",
    },
    {
      find: '    const ms = Math.min(900, 250 + Math.hypot(x - from.x, y - from.y) * 0.9);\n',
      replace: `    const ms = Math.min(900, 250 + Math.hypot(x - from.x, y - from.y) * 0.9);
    this.events.push({ t: this.now(), type: 'move', from, to: { x, y }, ms });\n`,
    },
    {
      find: '    await wait(150);\n',
      replace: `    await wait(150);
    this.events.push({ t: this.now(), type: 'click', x, y });\n`,
    },
    {
      find: '      const y = start.y + ((end.y - start.y) * step) / steps;\n',
      replace: `      const y = start.y + ((end.y - start.y) * step) / steps;
      this.events.push({ t: this.now(), type: 'move', from: this.position, to: { x, y }, ms: 40 });\n`,
    },
  ],
};

// Each text must be there exactly once. Else the recorder is not the one that PATCHES knows.
export function patchText(file, text, patches) {
  return patches.reduce((current, { find, replace }) => {
    const parts = current.split(find);
    if (parts.length !== 2) {
      const problem = parts.length === 1 ? 'is missing' : 'is there more than once';
      const message = `The recorder of AI ToolBelt looks different. This text ${problem} in ${file}: ${find.trim()}`;
      throw new PostsError('recorder-changed', message, { file, find });
    }
    return parts.join(replace);
  }, text);
}

// Never leaves half a file when the command is stopped.
async function writeJson(file, value) {
  const temporary = `${file}.new`;
  await writeFile(temporary, JSON.stringify(value));
  await rename(temporary, file);
}

async function readJson(file) {
  return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : null;
}

const PATCHES_HASH = createHash('sha256').update(JSON.stringify(PATCHES)).digest('hex');

export const copyFolder = (config, tag) => join(config.cacheDir, 'repo', tag);

// Gives the path of the copy. A finished copy is used again, with the scenes that the agent changed.
export async function prepareCopy({ run, config, tag }) {
  if (compareTags(tag, config.oldestVideoTag) < 0) {
    const message = `The recordings need ${config.oldestVideoTag} or newer. ${tag} is too old.`;
    throw new PostsError('tag-too-old', message, { oldest: config.oldestVideoTag });
  }
  const copy = copyFolder(config, tag);
  const file = join(copy, 'ready.json');
  const ready = await readJson(file);
  if (!ready) await createCopy({ run, config, tag, copy });
  else if (ready.patches !== PATCHES_HASH) await patchAgain({ run, config, tag, copy });
  if (ready?.patches !== PATCHES_HASH) await writeJson(file, { tag, patches: PATCHES_HASH });
  await copyFile(RUNNER, join(copy, DEMOS, 'run.ts'));
  return copy;
}

const copyStep = (run, what, file, args, options) =>
  runStep(run, { code: 'copy-failed', message: `${what} failed.` }, file, args, options);

// Writes nothing when one of the patches does not fit.
async function writePatched(copy, readOriginal) {
  const files = [];
  for (const [file, patches] of Object.entries(PATCHES)) {
    files.push([join(copy, file), patchText(file, await readOriginal(file), patches)]);
  }
  for (const [path, text] of files) await writeFile(path, text);
}

// The skill has other patches than at the time of the copy. Everything else in the copy stays.
const patchAgain = ({ run, config, tag, copy }) =>
  writePatched(copy, async (file) => {
    const args = ['show', `${tag}:${file}`];
    return (await copyStep(run, 'git show', 'git', args, { cwd: config.repoDir })).stdout;
  });

async function createCopy({ run, config, tag, copy }) {
  const archive = `${copy}.tar`;
  const step = (...args) => copyStep(run, ...args);
  await rm(copy, { recursive: true, force: true });
  await mkdir(copy, { recursive: true });
  await step('git archive', 'git', ['archive', '--format=tar', `--output=${archive}`, tag], {
    cwd: config.repoDir,
  });
  await step('tar', 'tar', ['-xf', archive, '-C', copy]);
  await rm(archive, { force: true });
  // Before npm ci, which needs some minutes.
  await writePatched(copy, (file) => readFile(join(copy, file), 'utf8'));
  await step('npm ci', 'npm', ['ci', '--include=dev', '--no-audit', '--no-fund'], {
    cwd: copy,
    timeoutMs: 15 * MINUTE,
  });
  await step('The build of the extension', process.execPath, ['esbuild.mjs'], {
    cwd: copy,
    timeoutMs: 5 * MINUTE,
  });
}

// The scenes of the copy, by name.
export async function listScenes(copy) {
  const names = await readdir(join(copy, DEMOS, 'scenes'));
  return names
    .filter((name) => name.endsWith('.ts'))
    .map((name) => name.slice(0, -3))
    .sort();
}

async function filesBelow(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

// Changes when something changes that is visible in the recording of the scene.
async function hashScene(copy, id) {
  const demos = join(copy, DEMOS);
  const folders = await Promise.all(
    ['fixtures', 'fake', 'lib'].map((name) => filesBelow(join(demos, name))),
  );
  const files = [join(demos, 'scenes', `${id}.ts`), join(demos, 'run.ts'), ...folders.flat()];
  const hash = createHash('sha256');
  for (const file of files.sort()) {
    const content = await readFile(file);
    hash.update(`${file.slice(demos.length)}\0${content.length}\0`).update(content);
  }
  return hash.digest('hex');
}

// The picture that is visible at each second. Time inside of a cut is not for the film.
export function sheetPictures({ frames, cuts, end }) {
  const pictures = [];
  for (let second = 0; second * 1000 <= end; second += 1) {
    const at = second * 1000;
    if (cuts.some((cut) => at >= cut.from && at < cut.to)) continue;
    const frame = frames.findLast((entry) => entry.at <= at) ?? frames[0];
    pictures.push({ file: frame.file, label: `${second} s` });
  }
  return pictures;
}

// The clicks that the film can show: the time in seconds in the recording, and the place in the window.
function visibleClicks({ events, cuts }) {
  return events
    .filter(({ t, type }) => type === 'click' && !cuts.some((cut) => t >= cut.from && t < cut.to))
    .map(({ t, x, y }) => ({ at: Math.round(t / 10) / 100, x: Math.round(x), y: Math.round(y) }));
}

// Gives what the recorder wrote, without the hash.
async function runScene({ run, copy, output, folder, id }) {
  const picture = join(folder, 'error.png');
  await rm(picture, { force: true });
  const args = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `${DEMOS}/run.ts`, id];
  const failed = {
    code: 'recording-failed',
    message: `The scene ${id} failed.`,
    details: { scene: id },
  };
  const options = { cwd: copy, env: { POSTS_OUT: output }, timeoutMs: 10 * MINUTE };
  try {
    await runStep(run, failed, process.execPath, args, options);
  } catch (error) {
    if (error.code === failed.code && existsSync(picture)) error.details.picture = picture;
    throw error;
  }
  return readJson(join(folder, 'raw.json'));
}

async function recordScene({ run, copy, output, programs, id, hash }) {
  const folder = join(output, id);
  const file = join(folder, 'rec.json');
  const sheet = join(folder, 'sheet.jpg');
  const describe = (recording, reused) => ({
    id,
    folder,
    seconds: recording.end / 1000,
    cuts: recording.cuts,
    clicks: visibleClicks(recording),
    sheet,
    reused,
  });
  const old = await readJson(file);
  // The recorder writes this file only for a scene with the replayed agent.
  const hasAgent = () => existsSync(join(folder, 'docker.json'));
  if (old?.hash === hash) {
    // A recording of an older version of the skill does not have it.
    if (old.hasAgent === undefined) await writeJson(file, { ...old, hasAgent: hasAgent() });
    return describe(old, true);
  }
  const recording = await runScene({ run, copy, output, folder, id });
  await makeSheet({ programs, pictures: sheetPictures(recording), target: sheet, run });
  // rec.json comes after the sheet: only a finished recording has it.
  await writeJson(file, { ...recording, hasAgent: hasAgent(), hash });
  // The profile of VS Code and the sample files are only for the recording.
  for (const name of ['.local', 'bin', 'data', 'files', 'raw.json']) {
    await rm(join(folder, name), { recursive: true, force: true });
  }
  return describe(recording, false);
}

// One scene after the other, because the recorder uses one short folder for all of them.
export async function recordScenes({ run, config, tag, ids }) {
  const copy = copyFolder(config, tag);
  const scenes = await listScenes(copy);
  const unknown = ids.filter((id) => !scenes.includes(id));
  if (unknown.length > 0) {
    const message = `There is no scene ${unknown.join(', ')} in ${tag}.`;
    throw new PostsError('unknown-scene', message, { scenes });
  }
  const programs = await findPrograms({ run, config });
  const output = join(config.cacheDir, 'recordings', tag);
  const recordings = [];
  for (const id of ids) {
    const hash = await hashScene(copy, id);
    recordings.push(await recordScene({ run, copy, output, programs, id, hash }));
  }
  return recordings;
}
