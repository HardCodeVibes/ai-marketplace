// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Draws the film with browsers, makes the video with ffmpeg, and checks the finished file.

import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

import { endAtStop, PostsError, reasonOf, run as runProgram, runStep } from './base.mjs';
import { parseTag } from './range.mjs';
import { copyFolder } from './recorder.mjs';
import { fileStamp } from './session.mjs';
import { buildFilm, checkStoryboard, MAX_SECONDS, MIN_SECONDS, STORYBOARD } from './storyboard.mjs';
import { finding } from './texts.mjs';
import { findEntry, findPrograms, makeSheet } from './tools.mjs';

const VIDEO_END = '_vscode-aitoolbelt.mp4';
// For messages when there is no video yet.
const ANY_VIDEO = `<YYYYMMDDhhmmss>${VIDEO_END}`;
const SIZE = { width: 1920, height: 1080 };
const RATE = 30;
const MAX_BYTES = 90_000_000;
// A browser draws this many pictures in a row.
const BLOCK = 45;
const SHEET_SECONDS = 2;
const MINUTE = 60_000;
const PAGE = new URL('../../film/film.html', import.meta.url).href;

const defaultWorkers = () => Math.max(1, Math.min(10, availableParallelism() - 2));

// Gives the names of the videos in the folder. The newest one is the last one.
async function videoNames(folder) {
  const names = await readdir(folder);
  return names
    .filter((name) => name.endsWith(VIDEO_END) && /^\d{14}$/.test(name.slice(0, -VIDEO_END.length)))
    .sort();
}

async function readOptional(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Gives the recordings of the storyboard that exist, by name.
async function readRecordings(config, storyboard) {
  const recordings = new Map();
  const tag = parseTag(storyboard?.tag ?? '');
  const scenes = storyboard?.scenes;
  if (!tag || !Array.isArray(scenes)) return recordings;
  for (const id of new Set(scenes.map((scene) => scene?.recording))) {
    // The name is part of a path.
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) continue;
    const text = await readOptional(join(config.cacheDir, 'recordings', tag, id, 'rec.json'));
    if (text !== null) recordings.set(id, JSON.parse(text));
  }
  return recordings;
}

// Gives the problems of the storyboard, or null when there is no storyboard.
async function readStoryboard(folder, config) {
  const text = await readOptional(join(folder, STORYBOARD));
  if (text === null) return null;
  let storyboard;
  try {
    storyboard = JSON.parse(text);
  } catch (error) {
    return { problems: [finding(STORYBOARD, 'json', `This is no valid JSON: ${error.message}`)] };
  }
  const recordings = await readRecordings(config, storyboard);
  return { storyboard, recordings, problems: checkStoryboard(storyboard, recordings) };
}

async function loadFilm(folder, config) {
  const result = await readStoryboard(folder, config);
  if (!result) throw new PostsError('storyboard', `There is no ${STORYBOARD} in ${folder}.`, { folder });
  const { storyboard, recordings, problems } = result;
  if (problems.length > 0) {
    throw new PostsError('storyboard', `${STORYBOARD} has problems. Fix them first.`, { problems });
  }
  return { tag: parseTag(storyboard.tag), film: buildFilm(storyboard, recordings) };
}

// Gives a function that opens a browser. Chromium comes first, then Firefox.
async function findBrowser({ run, config, programs, tag }) {
  const copy = copyFolder(config, tag);
  let playwright;
  try {
    playwright = createRequire(join(copy, 'package.json'))('playwright-core');
  } catch {
    throw new PostsError('no-copy', `There is no finished copy of ${tag}. Run the command setup first.`, { copy });
  }
  const options = {
    env: { ...process.env, ...programs.env },
    // This process ends the browsers itself, so it can clean up before its end.
    ...{ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false },
  };
  const chromium = () =>
    playwright.chromium.launch({
      ...options,
      executablePath: programs.chromium,
      args: [
        '--force-color-profile=srgb',
        '--allow-file-access-from-files',
        '--font-render-hinting=none',
        '--disable-lcd-text',
      ],
    });
  const problems = [];
  const works = async (launch) => {
    try {
      await (await launch()).close();
      return true;
    } catch (error) {
      // The log after this mark says the same again.
      problems.push(error.message.split('Call log:')[0].trim().slice(0, 2000));
      return false;
    }
  };
  if (process.env.POSTS_BROWSER !== 'firefox' && (await works(chromium))) return chromium;

  const executablePath = await installFirefox({ run, config, copy });
  const firefox = () =>
    playwright.firefox.launch({
      ...options,
      executablePath,
      // The page reads its fonts from files.
      firefoxUserPrefs: { 'security.fileuri.strict_origin_policy': false },
    });
  if (await works(firefox)) return firefox;
  throw noBrowser(problems.join('\n\n'));
}

const noBrowser = (output) =>
  new PostsError('no-browser', 'No browser starts, so there is no video.', { output });

async function installFirefox({ run, config, copy }) {
  const folder = join(config.cacheDir, 'browsers');
  const find = () => findEntry(folder, (entry) => entry.isFile() && entry.name === 'firefox');
  const installed = await find();
  if (installed) return installed;
  const cli = join(copy, 'node_modules', 'playwright-core', 'cli.js');
  const options = { env: { PLAYWRIGHT_BROWSERS_PATH: folder }, timeoutMs: 10 * MINUTE };
  const { code, stdout, stderr } = await run(process.execPath, [cli, 'install', 'firefox'], options);
  const file = await find();
  if (code !== 0 || !file) throw noBrowser(`${stdout}\n${stderr}`.trim().slice(-4000));
  return file;
}

// Draws the moments of the film. Each entry has seconds and the file for its picture.
async function drawPictures({ openBrowser, film, pictures, workers }) {
  let next = 0;
  let isFailed = false;
  const work = async () => {
    const browser = await openBrowser();
    // A browser that is already gone needs no end.
    const forget = endAtStop(() => browser.close().catch(() => {}));
    try {
      const page = await browser.newPage({ viewport: SIZE });
      await page.goto(PAGE);
      await page.evaluate((data) => window.film.load(data), film);
      while (next < pictures.length && !isFailed) {
        const block = pictures.slice(next, next + BLOCK);
        next += BLOCK;
        for (const { seconds, file } of block) {
          if (isFailed) return;
          await page.evaluate((time) => window.film.renderAt(time), seconds);
          await page.screenshot({ path: file, type: 'jpeg', quality: 96 });
        }
      }
    } catch (error) {
      isFailed = true;
      throw error;
    } finally {
      forget();
      await browser.close().catch(() => {});
    }
  };
  const count = Math.min(workers, Math.ceil(pictures.length / BLOCK));
  const results = await Promise.allSettled(Array.from({ length: count }, work));
  const failed = results.find(({ status }) => status === 'rejected');
  if (!failed) return;
  const reason = reasonOf(failed.reason);
  if (reason instanceof PostsError) throw reason;
  throw new PostsError('render-failed', `Cannot draw the film: ${reason.message}`);
}

async function emptyFolder(...parts) {
  const folder = join(...parts);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  return folder;
}

// The moments when each text is complete, and each visible click.
function stillTimes({ scenes }) {
  const times = scenes.flatMap((scene) => {
    const end = scene.start + scene.seconds;
    if (scene.type !== 'clip') return [end - 0.2];
    const texts = scene.captions.map((_, index) => (scene.captions[index + 1]?.at ?? end) - 0.2);
    const clicks = scene.events
      .filter(({ type }) => type === 'click')
      .flatMap(({ at }) =>
        scene.parts
          .filter(({ from, to }) => at >= from && at < to)
          .map(({ from, start, speed }) => start + (at - from) / speed + 0.1),
      );
    return [...texts, ...clicks];
  });
  return times.map((time) => Math.round(time * 100) / 100).sort((a, b) => a - b);
}

// Gives the sheet. The single pictures are in the same folder, in full size.
export async function renderStills({
  folder,
  config,
  programs,
  times,
  workers = defaultWorkers(),
  run = runProgram,
  openBrowser,
}) {
  const { tag, film } = await loadFilm(folder, config);
  const moments = times ?? stillTimes(film);
  const wrong = moments.find((time) => time > film.seconds);
  if (wrong !== undefined) {
    throw new PostsError('usage', `The film has ${film.seconds} seconds. ${wrong} is after its end.`);
  }
  const work = await emptyFolder(config.cacheDir, 'work', 'stills');
  const pictures = moments.map((seconds) => ({
    seconds,
    file: join(work, `${seconds}.jpg`),
    label: `${seconds} s`,
  }));
  const open = openBrowser ?? (await findBrowser({ run, config, programs, tag }));
  await drawPictures({ openBrowser: open, film, pictures, workers });
  return makeSheet({ programs, pictures, target: join(work, 'sheet.jpg'), run });
}

// The old video stays until the new one is complete.
export async function renderVideo({
  folder,
  config,
  programs,
  workers = defaultWorkers(),
  run = runProgram,
  now = () => new Date(),
  openBrowser,
}) {
  const { tag, film } = await loadFilm(folder, config);
  const frames = await emptyFolder(config.cacheDir, 'work', 'frames');
  const pictures = Array.from({ length: Math.round(film.seconds * RATE) }, (_, index) => ({
    seconds: index / RATE,
    file: join(frames, `${String(index).padStart(5, '0')}.jpg`),
  }));
  const open = openBrowser ?? (await findBrowser({ run, config, programs, tag }));
  await drawPictures({ openBrowser: open, film, pictures, workers });

  const name = fileStamp(now()) + VIDEO_END;
  const video = join(folder, name);
  const temporary = join(folder, 'new.mp4');
  try {
    await encode({ run, programs, frames, target: temporary });
    await rename(temporary, video);
    const old = (await videoNames(folder)).filter((other) => other !== name);
    for (const other of old) await rm(join(folder, other), { force: true });
  } finally {
    await rm(temporary, { force: true });
  }
  await rm(frames, { recursive: true, force: true });
  const sheet = await makeVideoSheet({ run, config, programs, video });
  return { video, seconds: film.seconds, bytes: (await stat(video)).size, sheet };
}

const ffmpegStep = (run, programs, args) =>
  runStep(
    run,
    { code: 'render-failed', message: 'ffmpeg failed.' },
    programs.ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-y', ...args],
    { env: programs.env, timeoutMs: 30 * MINUTE },
  );

// JPG files have other color values than a video in this size. Without the change, the colors differ.
const JPG_COLORS = 'color_matrix=bt601';
const VIDEO_COLORS = 'color_matrix=bt709';
const TO_VIDEO = `scale=in_range=pc:in_${JPG_COLORS}:out_range=tv:out_${VIDEO_COLORS}`;
const TO_JPG = `scale=in_range=tv:in_${VIDEO_COLORS}:out_range=pc:out_${JPG_COLORS}`;

function encode({ run, programs, frames, target }) {
  return ffmpegStep(run, programs, [
    ...['-framerate', String(RATE), '-i', join(frames, '%05d.jpg'), '-vf', TO_VIDEO],
    ...['-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p'],
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
    ...['-an', '-movflags', '+faststart', target],
  ]);
}

// The pictures come from the finished video, not from the frames.
async function makeVideoSheet({ run, config, programs, video }) {
  const work = await emptyFolder(config.cacheDir, 'work', 'video');
  const every = `select=not(mod(n\\,${SHEET_SECONDS * RATE})),${TO_JPG}`;
  const target = join(work, '%03d.jpg');
  await ffmpegStep(run, programs, [
    ...['-i', video, '-vf', every, '-fps_mode', 'passthrough', '-q:v', '2', '-start_number', '0', target],
  ]);
  const pictures = (await readdir(work))
    .sort()
    .map((name) => ({ file: join(work, name), label: `${parseInt(name, 10) * SHEET_SECONDS} s` }));
  return makeSheet({ programs, pictures, target: join(work, 'sheet.jpg'), run });
}

// Checks the output of ffprobe with -show_streams and -show_format.
export function checkProbe(probe, { name = ANY_VIDEO, fastStart, bytes }) {
  const findings = [];
  const check = (isGood, rule, message, value) => {
    if (!isGood) findings.push(finding(name, rule, message, value));
  };
  const seconds = Number(probe.format?.duration);
  check(
    seconds >= MIN_SECONDS - 0.1 && seconds <= MAX_SECONDS + 0.1,
    'length',
    `The video must have ${MIN_SECONDS} to ${MAX_SECONDS} seconds.`,
    seconds,
  );
  const video = probe.streams.find(({ codec_type: type }) => type === 'video');
  check(video?.codec_name === 'h264', 'codec', 'The video must use H.264.', video?.codec_name);
  if (video) {
    const { width, height, r_frame_rate: rate, pix_fmt: format } = video;
    const isSize = width === SIZE.width && height === SIZE.height;
    check(isSize, 'resolution', `The video must have ${SIZE.width} x ${SIZE.height} pixels.`, `${width} x ${height}`);
    check(rate === `${RATE}/1`, 'frame-rate', `The video must have ${RATE} frames per second.`, rate);
    check(format === 'yuv420p', 'pixel-format', 'The video must use yuv420p.', format);
  }
  const hasAudio = probe.streams.some(({ codec_type: type }) => type === 'audio');
  check(!hasAudio, 'audio', 'The video must have no audio track.');
  check(fastStart, 'faststart', 'The video must be able to start before its download ends.');
  check(bytes <= MAX_BYTES, 'file-size', `The video must have at most ${MAX_BYTES / 1e6} MB.`, bytes);
  return findings;
}

// An MP4 file is a list of boxes. The index (moov) must come before the pictures (mdat).
export async function isFastStart(file) {
  const handle = await open(file);
  try {
    const header = Buffer.alloc(16);
    let position = 0;
    for (;;) {
      const { bytesRead } = await handle.read(header, 0, 16, position);
      if (bytesRead < 8) return false;
      const type = header.toString('latin1', 4, 8);
      if (type === 'moov') return true;
      if (type === 'mdat') return false;
      const small = header.readUInt32BE(0);
      const size = small === 1 ? Number(header.readBigUInt64BE(8)) : small;
      if (size < 8) return false;
      position += size;
    }
  } finally {
    await handle.close();
  }
}

// Gives the problems of the storyboard and of the video. Without a storyboard, there is no video.
export async function checkVideo(folder, { config, run = runProgram }) {
  const result = await readStoryboard(folder, config);
  if (!result) return [];
  const name = (await videoNames(folder)).at(-1);
  if (!name) {
    return [...result.problems, finding(ANY_VIDEO, 'missing-file', `The file ${ANY_VIDEO} is missing.`)];
  }
  const video = join(folder, name);
  const stats = await stat(video);
  const problems = [...result.problems];
  if (stats.mtimeMs < (await stat(join(folder, STORYBOARD))).mtimeMs) {
    const text = `${name} is older than ${STORYBOARD}. Run the command render again.`;
    problems.push(finding(name, 'outdated', text));
  }
  const { ffprobe, env } = await findPrograms({ run, config });
  const args = ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video];
  const { code, stdout } = await run(ffprobe, args, { env });
  if (code !== 0) {
    return [...problems, finding(name, 'video', `${name} is no video that ffprobe can read.`)];
  }
  const facts = { name, fastStart: await isFastStart(video), bytes: stats.size };
  return [...problems, ...checkProbe(JSON.parse(stdout), facts)];
}
