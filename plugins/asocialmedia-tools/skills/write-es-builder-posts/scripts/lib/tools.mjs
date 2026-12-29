// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The programs for the recordings and the film: finds them, installs them and draws sheets.
// They belong to the recorder of es-builder and are in its cache. Nothing needs admin rights.

import { existsSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { endAtStop, PostsError, reasonOf, runStep } from './base.mjs';

// The first setup builds EmulationStation.
const INSTALL_TIMEOUT = 60 * 60_000;
const SETUP = fileURLToPath(new URL('../../recorder/setup.sh', import.meta.url));
const FONT = new URL('../../film/fonts/inter.woff2', import.meta.url).href;
// The recorder writes one of these files after each finished step of its installation.
const STEPS = ['packages', 'browser', 'games', 'bundle', 'theme', 'fceumm', 'emulationstation'];

async function findChromium(folder) {
  if (!existsSync(folder)) return undefined;
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const entry = entries.find((e) => e.isFile() && e.name === 'chrome-headless-shell');
  return entry && join(entry.parentPath, entry.name);
}

// The same folders as in tools_env of the recorder.
function libraryPath(system) {
  const arch = `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-linux-gnu`;
  const lib = join(system, 'usr', 'lib', arch);
  const folders = [lib, join(system, 'lib', arch), ...['pulseaudio', 'blas', 'lapack'].map((name) => join(lib, name))];
  return folders.join(':');
}

async function locate({ demosDir }) {
  const inside = (...parts) => {
    const file = join(demosDir, ...parts);
    return existsSync(file) ? file : undefined;
  };
  const programs = {
    ffmpeg: inside('sys', 'usr', 'bin', 'ffmpeg'),
    ffprobe: inside('sys', 'usr', 'bin', 'ffprobe'),
    chromium: await findChromium(join(demosDir, 'browsers')),
    playwright: inside('node', 'node_modules', 'playwright-core'),
  };
  const names = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', chromium: 'Chromium', playwright: 'playwright-core' };
  const missing = [
    ...Object.keys(names).filter((key) => !programs[key]).map((key) => names[key]),
    ...STEPS.filter((step) => !inside('stamps', step)),
  ];
  return { missing, programs: { ...programs, env: { LD_LIBRARY_PATH: libraryPath(join(demosDir, 'sys')) } } };
}

const noTools = (missing, advice) =>
  new PostsError('no-tools', `Missing: ${missing.join(', ')}. ${advice}`, { missing });

// Start ffmpeg, ffprobe and chromium with env.
export async function findPrograms({ config }) {
  const { missing, programs } = await locate(config);
  if (missing.length > 0) throw noTools(missing, 'Run the command setup first.');
  return programs;
}

const isLinuxContainer = () =>
  process.platform === 'linux' &&
  (existsSync('/.dockerenv') || process.env.DEVCONTAINER === 'true');

// Stops early when something is missing and this machine is not the right place to install it.
export async function checkInstall({ config, canInstall = isLinuxContainer() }) {
  const { missing } = await locate(config);
  if (missing.length > 0 && !canInstall) {
    throw noTools(missing, 'The setup installs them only inside a Linux container.');
  }
}

export async function installPrograms({ run, config, copy }) {
  const { missing } = await locate(config);
  if (missing.length > 0) {
    const error = { code: 'install-failed', message: 'The setup of the recorder failed.' };
    await runStep(run, error, 'bash', [SETUP, copy, config.demosDir], { timeoutMs: INSTALL_TIMEOUT });
  }
  return findPrograms({ config });
}

export async function openBrowser(programs) {
  try {
    const { chromium } = createRequire(import.meta.url)(programs.playwright);
    return await chromium.launch({
      executablePath: programs.chromium,
      env: { ...process.env, ...programs.env },
      // This process ends the browsers itself, so it can clean up before its end.
      ...{ handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false },
      args: [
        '--force-color-profile=srgb',
        '--allow-file-access-from-files',
        '--font-render-hinting=none',
        '--disable-lcd-text',
      ],
    });
  } catch (error) {
    // The log after this mark says the same again.
    const output = error.message.split('Call log:')[0].trim().slice(0, 4000);
    throw new PostsError('no-browser', 'Chromium does not start, so there is no picture and no video.', { output });
  }
}

const escapeHtml = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

const sheetPage = (pictures) => `<!doctype html>
<meta charset="utf-8">
<style>
  @font-face { font-family: Inter; src: url("${FONT}"); }
  body { margin: 0; padding: 6px; background: #111; color: #fff; font: 22px Inter; }
  body { display: grid; grid-template-columns: repeat(4, 480px); gap: 12px; }
  figure { margin: 0; text-align: center; }
  img { display: block; width: 480px; }
</style>
${pictures
  .map(({ file, label }) => `<figure><img src="${pathToFileURL(file).href}">${escapeHtml(label)}</figure>`)
  .join('\n')}
`;

// One picture with a label for each entry: 4 columns, each 480 pixels wide.
export async function makeSheet({ pictures, target, openBrowser: open }) {
  const page = `${target}.html`;
  await writeFile(page, sheetPage(pictures));
  let browser;
  let forget;
  try {
    browser = await open();
    forget = endAtStop(() => browser.close().catch(() => {}));
    const tab = await browser.newPage({ viewport: { width: 1968, height: 100 } });
    await tab.goto(pathToFileURL(page).href);
    // A picture that cannot be read stops here.
    await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
    await tab.evaluate(() => document.fonts.ready.then(() => {}));
    await tab.screenshot({ path: target, type: 'jpeg', quality: 92, fullPage: true });
    return target;
  } catch (error) {
    const reason = reasonOf(error);
    if (reason instanceof PostsError) throw reason;
    throw new PostsError('sheet-failed', `Cannot make the sheet ${target}: ${reason.message}`, { target });
  } finally {
    forget?.();
    await browser?.close().catch(() => {});
    await rm(page, { force: true });
  }
}
