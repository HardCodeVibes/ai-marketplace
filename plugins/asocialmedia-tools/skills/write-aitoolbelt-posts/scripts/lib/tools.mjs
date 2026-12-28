// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The programs for the recordings and the film: finds them and installs what is missing.
// Everything goes into the cache of the user. Nothing needs admin rights.

import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { PostsError, run as runProgram, runStep } from './base.mjs';

const INSTALL_TIMEOUT = 20 * 60_000;
// Tools of the recorder. "npm run demos:setup" of AI ToolBelt installs them.
const DEMO_TOOLS = {
  vscodeServer: 'VS Code server',
  chromium: 'Chromium',
  libraries: 'system libraries',
  ffmpeg: 'ffmpeg',
  ffprobe: 'ffprobe',
  gifsicle: 'gifsicle',
};
const NAMES = { ...DEMO_TOOLS, montage: 'ImageMagick' };

export async function findEntry(folder, matches) {
  if (!existsSync(folder)) return undefined;
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const entry = entries.find(matches);
  return entry && join(entry.parentPath, entry.name);
}

const magickFolder = (config) => join(config.cacheDir, 'magick');

// The program of the system wins. Else the unpacked Debian package, which must find its own files.
async function findMontage({ run, config }) {
  try {
    await run('montage', ['-version']);
    return { montage: 'montage' };
  } catch (error) {
    if (error.code !== 'start-failed') throw error;
  }
  const root = magickFolder(config);
  const bin = join(root, 'usr', 'bin');
  // Debian adds the version to the name, for example montage-im6.q16.
  const montage = await findEntry(bin, (e) => e.isFile() && e.name.startsWith('montage'));
  if (!montage) return {};
  const coders = await findEntry(join(root, 'usr', 'lib'), (e) => e.name === 'coders');
  const settings = await findEntry(join(root, 'etc'), (e) => e.name.startsWith('ImageMagick'));
  return {
    montage,
    // coders is LIBRARIES/ImageMagick-VERSION/modules-Q16/coders.
    libraries: dirname(dirname(dirname(coders))),
    env: { MAGICK_CONFIGURE_PATH: settings, MAGICK_CODER_MODULE_PATH: coders },
  };
}

async function locate({ run, config }) {
  const { demosDir } = config;
  const inside = (...parts) => {
    const file = join(demosDir, ...parts);
    return existsSync(file) ? file : undefined;
  };
  // This file has the folders of the libraries. It is the last step of the installation.
  const ready = inside('system', 'ready');
  const program = (name) => ready && inside('system', 'usr', 'bin', name);
  const magick = await findMontage({ run, config });
  const libraries = ready && (await readFile(ready, 'utf8')).trim();
  return {
    vscodeServer: inside('vscode-server', 'bin', 'code-server'),
    chromium: await findEntry(
      join(demosDir, 'browsers'),
      (entry) => entry.isFile() && entry.name === 'chrome-headless-shell',
    ),
    libraries,
    ffmpeg: program('ffmpeg'),
    ffprobe: program('ffprobe'),
    gifsicle: program('gifsicle'),
    montage: magick.montage,
    // ImageMagick has no font of its own. This one comes with the demo tools.
    font: await findEntry(join(demosDir, 'system', 'usr', 'share', 'fonts'), (entry) =>
      /^Inter(-Regular|Variable)?\.(otf|ttf|ttc)$/.test(entry.name),
    ),
    env: {
      LD_LIBRARY_PATH: [libraries, magick.libraries].filter(Boolean).join(':'),
      ...magick.env,
    },
  };
}

const missingIn = (found) => Object.keys(NAMES).filter((key) => !found[key]);

function noTools(missing, advice) {
  const names = missing.map((key) => NAMES[key]);
  return new PostsError('no-tools', `Missing: ${names.join(', ')}. ${advice}`, { missing: names });
}

// Start each of these programs with env.
export async function findPrograms({ run, config }) {
  const found = await locate({ run, config });
  const missing = missingIn(found);
  if (missing.length > 0) throw noTools(missing, 'Run the command setup first.');
  const { ffmpeg, ffprobe, chromium, montage, font, env } = found;
  return { ffmpeg, ffprobe, chromium, montage, font, env };
}

const isLinuxContainer = () =>
  process.platform === 'linux' &&
  (existsSync('/.dockerenv') || process.env.DEVCONTAINER === 'true');

// Stops early when something is missing and this machine is not the right place to install it.
export async function checkInstall({ run, config, canInstall = isLinuxContainer() }) {
  const missing = missingIn(await locate({ run, config }));
  if (missing.length > 0 && !canInstall) {
    throw noTools(missing, 'The setup installs them only inside a Linux container.');
  }
}

export async function installPrograms({ run, config, copy }) {
  const missing = missingIn(await locate({ run, config }));
  if (missing.some((key) => Object.hasOwn(DEMO_TOOLS, key))) {
    const error = { code: 'install-failed', message: 'The setup of the demo tools failed.' };
    const options = { cwd: copy, timeoutMs: INSTALL_TIMEOUT };
    await runStep(run, error, 'npm', ['run', 'demos:setup'], options);
  }
  if (missing.includes('montage')) await installMagick({ run, config });
  return findPrograms({ run, config });
}

// Unpacks Debian packages into the cache, as AI ToolBelt does it. apt checks the signatures.
async function installMagick({ run, config }) {
  const work = join(config.cacheDir, 'magick-setup');
  const debs = join(work, 'debs');
  const root = join(work, 'root');
  await rm(work, { recursive: true, force: true });
  for (const folder of ['state/lists/partial', 'cache/archives/partial', 'debs', 'root']) {
    await mkdir(join(work, folder), { recursive: true });
  }
  // Without its own packages in the list of the system, apt always gives all of them.
  const status = (await readFile('/var/lib/dpkg/status', 'utf8'))
    .split(/\n{2,}/)
    .filter((entry) => !/^Package: (imagemagick|libmagick)/m.test(entry));
  await writeFile(join(work, 'status'), `${status.join('\n\n')}\n`);
  const settings = [
    `Dir::State "${work}/state";`,
    `Dir::State::status "${work}/status";`,
    `Dir::Cache "${work}/cache";`,
    'Debug::NoLocking "true";',
    '#clear APT::Update::Post-Invoke;',
  ];
  await writeFile(join(work, 'apt.conf'), `${settings.join('\n')}\n`);

  const error = { code: 'install-failed', message: 'The installation of ImageMagick failed.' };
  const options = {
    cwd: debs,
    env: { APT_CONFIG: join(work, 'apt.conf') },
    timeoutMs: INSTALL_TIMEOUT,
  };
  const step = (file, args) => runStep(run, error, file, args, options);
  await step('apt-get', ['update']);
  const flags = ['--print-uris', '--yes', '--no-install-recommends'];
  const { stdout } = await step('apt-get', ['install', ...flags, 'imagemagick']);
  const names = [...stdout.matchAll(/^'[^']+' ([^_\s]+)_/gm)].map((match) => match[1]);
  await step('apt-get', ['download', ...names]);
  for (const name of await readdir(debs)) await step('dpkg-deb', ['-x', join(debs, name), root]);

  const target = magickFolder(config);
  await rm(target, { recursive: true, force: true });
  await rename(root, target);
  await rm(work, { recursive: true, force: true });
}

// One picture with a label for each entry: 4 columns, each 480 pixels wide.
export async function makeSheet({ programs, pictures, target, run = runProgram }) {
  const args = [
    ...['-background', '#111111', '-fill', '#ffffff', '-pointsize', '22'],
    ...(programs.font ? ['-font', programs.font] : []),
    // The size in brackets makes each picture small when it is read. This saves memory.
    ...pictures.flatMap(({ file, label }) => ['-label', label, `${file}[480x]`]),
    ...['-tile', '4x', '-geometry', '480x+6+6', '-quality', '92'],
    target,
  ];
  const error = {
    code: 'sheet-failed',
    message: `Cannot make the sheet ${target}.`,
    details: { target },
  };
  await runStep(run, error, programs.montage, args, { env: programs.env, timeoutMs: 5 * 60_000 });
  return target;
}
