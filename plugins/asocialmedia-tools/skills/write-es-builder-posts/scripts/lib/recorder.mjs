// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Makes a copy of a release of es-builder in the cache, puts the newest recorder into it and records
// scenes there. The project itself is only read.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, parse } from 'node:path';

import { PostsError, runStep } from './base.mjs';
import { compareTags, shortTag } from './range.mjs';
import { findPrograms, makeSheet, openBrowser as openChromium } from './tools.mjs';

const MINUTE = 60_000;
const DEMOS = 'scripts/demos';
const RATE = 30;

// What the film needs and the recorder of es-builder does not do. VERSION becomes the version of
// the release.
export const PATCHES = {
  // Web pages at double size.
  'scripts/demos/play.mjs': [
    {
      find: 'scale: 1280 / 1088,',
      replace:
        'scale: 2,',
    },
  ],
  // The picture with the TV and the web UI at double size.
  'scripts/demos/scenes/overview.mjs': [
    {
      find: 'newPage({ viewport: { width: WIDTH, height: HEIGHT } })',
      replace:
        'newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 })',
    },
    {
      find: 'scale: 1.25,',
      replace:
        'scale: 2.5,',
    },
    {
      find: '`[e][3:v]overlay=${WEB.x}:${WEB.y}:shortest=1[f]`',
      replace:
        '`[e][3:v]overlay=${2 * WEB.x}:${2 * WEB.y}:shortest=1[f]`',
    },
    {
      find: '`[f][4:v]overlay=${TV.x}:${TV.y}:eof_action=repeat[g]`',
      replace:
        '`[4:v]scale=${2 * TV.width}:${2 * TV.height}:flags=lanczos[tv]`,\n    `[f][tv]overlay=${2 * TV.x}:${2 * TV.y}:eof_action=repeat[g]`',
    },
  ],
  // The web UI shows the version of the release.
  'scripts/demos/lib/webui.sh': [
    {
      find: 'main.version=1.2.1"',
      replace:
        'main.version=VERSION"',
    },
    {
      find: "printf '1.2.0\\n' >\"$b/state/version\"",
      replace:
        "printf 'VERSION\\n' >\"$b/state/version\"",
    },
  ],
  // No small files for the documentation, and scenes that es-builder does not know.
  'scripts/demos/record.sh': [
    {
      find: '  encode_all "$work/raw.mp4" "$1" "$POSTER"\n',
      replace:
        '  :\n',
    },
    {
      find: '. "$DEMOS_ROOT/scripts/demos/lib/encode.sh"\n',
      replace:
        '. "$DEMOS_ROOT/scripts/demos/lib/encode.sh"\nDEMOS_IDS="$DEMOS_IDS ${POSTS_SCENE:-}"\n',
    },
  ],
};

// Each text must be there exactly once. Else the recorder is not the one that PATCHES knows.
export function patchText(file, text, patches, version) {
  return patches.reduce((current, { find, replace }) => {
    const parts = current.split(find);
    if (parts.length !== 2) {
      const problem = parts.length === 1 ? 'is missing' : 'is there more than once';
      const message = `The recorder of es-builder looks different. This text ${problem} in ${file}: ${find.trim()}`;
      throw new PostsError('recorder-changed', message, { file, find });
    }
    return parts.join(replace.replace('VERSION', version));
  }, text);
}

const hashOf = (...parts) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(`${part.length}\0`).update(part);
  return hash.digest('hex');
};

// Never leaves half a file when the command is stopped.
async function writeJson(file, value) {
  const temporary = `${file}.new`;
  await writeFile(temporary, JSON.stringify(value));
  await rename(temporary, file);
}

async function readJson(file) {
  return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : null;
}

const PATCHES_HASH = hashOf(JSON.stringify(PATCHES));

export const copyFolder = (config, tag) => join(config.cacheDir, 'repo', tag);

const scenesFolder = (copy) => join(copy, DEMOS, 'scenes');
const readyFile = (copy) => join(copy, 'ready.json');

// A scene has a file .mjs for the web UI, a file .sh for the TV, or both.
async function sceneFiles(copy) {
  const scenes = {};
  for (const name of (await readdir(scenesFolder(copy))).sort()) {
    const { name: id, ext } = parse(name);
    if (ext === '.mjs' || ext === '.sh') (scenes[id] ??= []).push(join(scenesFolder(copy), name));
  }
  return scenes;
}

// The hash of the files of a scene, for config.json.
export const hashFiles = async (files) => hashOf(...(await Promise.all(files.map((file) => readFile(file)))));

// Gives the path of the copy. A finished copy is used again, with the scenes that the agent added.
export async function prepareCopy({ run, config, tag }) {
  if (compareTags(tag, config.oldestVideoTag) < 0) {
    const message = `The recordings need ${config.oldestVideoTag} or newer. ${tag} is too old.`;
    throw new PostsError('tag-too-old', message, { oldest: config.oldestVideoTag });
  }
  const step = (what, file, args) =>
    runStep(run, { code: 'copy-failed', message: `${what} failed.` }, file, args, { cwd: config.repoDir });
  const { stdout } = await step('git rev-parse', 'git', ['rev-parse', `HEAD:${DEMOS}`]);
  const wanted = { tag, patches: PATCHES_HASH, recorder: stdout.trim() };
  const copy = copyFolder(config, tag);
  const ready = await readJson(readyFile(copy));
  if (!ready) await unpack(step, { tree: tag, target: copy });
  if (ready?.patches !== wanted.patches || ready.recorder !== wanted.recorder) {
    await renewRecorder(step, { copy, tag, ready });
    const scenes = {};
    const added = ready ? await addedScenes(copy, ready) : [];
    for (const [id, files] of Object.entries(await sceneFiles(copy))) {
      if (!added.includes(id)) scenes[id] = await hashFiles(files);
    }
    await writeJson(readyFile(copy), { ...wanted, scenes });
  }
  return copy;
}

// Puts the files of a commit into a new folder. Programs run without a shell, so there is no pipe.
async function unpack(step, { tree, paths = [], target }) {
  const archive = `${target}.tar`;
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  await step('git archive', 'git', ['archive', '--format=tar', `--output=${archive}`, tree, ...paths]);
  await step('tar', 'tar', ['-xf', archive, '-C', target]);
  await rm(archive, { force: true });
}

const addedScenes = async (copy, ready) =>
  Object.keys(await sceneFiles(copy)).filter((id) => !Object.hasOwn(ready.scenes, id));

// The old recorder stays until the new one is complete.
async function renewRecorder(step, { copy, tag, ready }) {
  const fresh = `${copy}.recorder`;
  await unpack(step, { tree: 'HEAD', paths: [DEMOS], target: fresh });
  const version = shortTag(tag).slice(1);
  for (const [file, patches] of Object.entries(PATCHES)) {
    const path = join(fresh, file);
    const text = existsSync(path) ? await readFile(path, 'utf8') : '';
    // Writing keeps the mode of the file, because the file exists.
    await writeFile(path, patchText(file, text, patches, version));
  }
  if (ready) {
    const files = await sceneFiles(copy);
    for (const id of await addedScenes(copy, ready)) {
      for (const file of files[id]) {
        await writeFile(join(scenesFolder(fresh), parse(file).base), await readFile(file));
      }
    }
  }
  await rm(join(copy, DEMOS), { recursive: true, force: true });
  await mkdir(join(copy, 'scripts'), { recursive: true });
  await rename(join(fresh, DEMOS), join(copy, DEMOS));
  await rm(fresh, { recursive: true, force: true });
}

// The scenes of the copy, by name.
export async function listScenes(copy, config) {
  return Object.keys(await sceneFiles(copy)).filter((id) => !config.blockedScenes.includes(id));
}

const CREDITS = /^(?:\/\/|#) credits: (.*)$/m;

// What a scene shows. The film needs it for the credits, so nothing is guessed.
export async function readSceneInfo(copy, id, config) {
  const files = (await sceneFiles(copy))[id];
  const known = config.scenes[id];
  // The hash says that config.json was made for this scene. A changed scene can show another game.
  if (known && known.hash === (await hashFiles(files))) {
    const { density, isGame = false, works, replayed } = known;
    return { density, isGame, works, replayed };
  }
  const isTv = files.every((file) => file.endsWith('.sh'));
  const { density = isTv ? 1 : 2, isGame = isTv } = known ?? {};
  return { density, isGame, ...(await readCredits(files, config)) };
}

async function readCredits(files, config) {
  const [file] = files;
  const texts = await Promise.all(files.map((path) => readFile(path, 'utf8')));
  const line = texts.map((text) => CREDITS.exec(text)?.[1]).find(Boolean);
  const known = Object.keys(config.works);
  const stop = (problem) => {
    const message = `${problem} Write a line such as: // credits: {"works": ["thwaite"], "replayed": []}`;
    throw new PostsError('no-credits', message, { file, works: known });
  };
  if (!line) stop(`${file} does not say what it shows.`);
  let credits;
  try {
    credits = JSON.parse(line);
  } catch {
    stop(`The credits in ${file} are no valid JSON.`);
  }
  const isList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  const { works, replayed } = credits ?? {};
  if (!isList(works) || !isList(replayed)) stop(`The credits in ${file} need the lists works and replayed.`);
  const unknown = works.filter((work) => !known.includes(work));
  if (unknown.length > 0) stop(`${file} names unknown works: ${unknown.join(', ')}.`);
  return { works, replayed };
}

// Changes when something changes that is visible in the recording of the scene.
async function hashScene(copy, id, info) {
  const demos = join(copy, DEMOS);
  const entries = await readdir(demos, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !file.startsWith(scenesFolder(copy)) || parse(file).name === id)
    .sort();
  const names = files.map((file) => file.slice(demos.length)).join('\n');
  return hashOf(names, JSON.stringify(info), await hashFiles(files));
}

// The picture that is visible at each second.
export function sheetPictures({ frames, end }) {
  const pictures = [];
  for (let second = 0; second * 1000 <= end; second += 1) {
    const frame = frames.findLast(({ at }) => at <= second * 1000) ?? frames[0];
    pictures.push({ file: frame.file, label: `${second} s` });
  }
  return pictures;
}

async function readSize({ run, programs, video, failed }) {
  const args = ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video];
  const { stdout } = await runStep(run, failed, programs.ffprobe, args, { env: programs.env });
  const { streams, format } = JSON.parse(stdout);
  const { width, height } = streams.find(({ codec_type: type }) => type === 'video');
  return { width, height, end: Math.round(Number(format.duration) * 1000) };
}

async function recordScene({ run, config, copy, output, programs, openBrowser, id, info }) {
  const folder = join(output, id);
  const sheet = join(folder, 'sheet.jpg');
  const hash = await hashScene(copy, id, info);
  const { works, replayed } = info;
  const describe = ({ end, window }, reused) => ({
    ...{ id, seconds: end / 1000, window, sheet, reused, works, replayed },
  });
  const old = await readJson(join(folder, 'rec.json'));
  if (old?.hash === hash) return describe(old, true);

  const failed = {
    code: 'recording-failed',
    message: `The scene ${id} failed.`,
    details: { scene: id },
  };
  // Only the first recording of a release builds the web UI, which needs some minutes.
  const options = {
    cwd: copy,
    env: { DEMOS_CACHE: config.demosDir, POSTS_SCENE: id },
    timeoutMs: 20 * MINUTE,
  };
  await runStep(run, failed, 'bash', [join(copy, DEMOS, 'record.sh'), id], options);
  const video = join(config.demosDir, 'work', id, 'raw.mp4');
  const { width, height, end } = await readSize({ run, programs, video, failed });

  // The old recording stays until the new pictures are complete.
  const fresh = `${folder}.new`;
  await rm(fresh, { recursive: true, force: true });
  await mkdir(join(fresh, 'frames'), { recursive: true });
  const args = [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-vf', `fps=${RATE}`],
    ...['-q:v', '2', '-start_number', '0', join(fresh, 'frames', '%05d.jpg')],
  ];
  await runStep(run, failed, programs.ffmpeg, args, { env: programs.env, timeoutMs: 10 * MINUTE });
  const names = (await readdir(join(fresh, 'frames'))).sort();
  await rm(folder, { recursive: true, force: true });
  await rename(fresh, folder);

  const recording = {
    window: { width: width / info.density, height: height / info.density },
    end,
    frames: names.map((name, index) => ({
      file: join(folder, 'frames', name),
      at: (index * 1000) / RATE,
    })),
    isGame: info.isGame,
    works,
    replayed,
    hash,
  };
  await makeSheet({ pictures: sheetPictures(recording), target: sheet, openBrowser });
  // rec.json comes after the sheet: only a finished recording has it.
  await writeJson(join(folder, 'rec.json'), recording);
  return describe(recording, false);
}

// One scene after the other, because the recorder uses one screen and one port for all of them.
export async function recordScenes({ run, config, tag, ids, openBrowser }) {
  const copy = copyFolder(config, tag);
  const scenes = await listScenes(copy, config);
  const unknown = ids.filter((id) => !scenes.includes(id));
  if (unknown.length > 0) {
    const message = `There is no scene ${unknown.join(', ')} for ${tag}.`;
    throw new PostsError('unknown-scene', message, { scenes });
  }
  const infos = [];
  for (const id of ids) infos.push([id, await readSceneInfo(copy, id, config)]);
  const programs = await findPrograms({ config });
  const open = openBrowser ?? (() => openChromium(programs));
  const output = join(config.cacheDir, 'recordings', tag);
  const recordings = [];
  for (const [id, info] of infos) {
    recordings.push(await recordScene({ run, config, copy, output, programs, openBrowser: open, id, info }));
  }
  return recordings;
}
