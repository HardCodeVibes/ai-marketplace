// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The npm registry: which versions are published, and the packages for the demo.

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PostsError } from './base.mjs';

const LIMIT = 15_000;
const INSTALL_TIMEOUT = 5 * 60_000;

export const versionOf = (tag) => tag.replace(/^v/, '');

// Gives null without network. The posts then leave these facts out.
export async function readRegistry({ config, from, to, fetch = globalThis.fetch }) {
  const read = async (name) => {
    const url = new URL(encodeURIComponent(name), config.registryUrl);
    const response = await fetch(url, { signal: AbortSignal.timeout(LIMIT) });
    if (!response.ok) throw new Error(`The registry answers with ${response.status}.`);
    return response.json();
  };
  try {
    const [original, fork] = await Promise.all([config.originalPackage, config.forkPackage].map(read));
    const has = (tag) => Object.hasOwn(fork.versions, versionOf(tag));
    // "latest" is the last stable release. A newer prerelease does not count.
    const version = original['dist-tags'].latest;
    return { from: has(from), to: has(to), original: { version, date: original.time[version].slice(0, 10) } };
  } catch {
    return null;
  }
}

// Gives a folder where require('exceljs') loads this package. An installed package is used again.
export async function installPackage({ run, config, name, version }) {
  const packages = join(config.cacheDir, 'packages');
  const target = join(packages, `${name === config.originalPackage ? 'original' : 'fork'}-${version}`);
  if (existsSync(target)) return target;
  await mkdir(packages, { recursive: true });
  const work = await mkdtemp(join(packages, 'new-'));
  try {
    await writeFile(join(work, 'package.json'), '{ "private": true }\n');
    // The demo needs no scripts of packages, so none of them run.
    const flags = ['--ignore-scripts', '--no-audit', '--no-fund', '--no-save'];
    const args = ['install', ...flags, '--prefix', work, `exceljs@npm:${name}@${version}`];
    const { code, stdout, stderr } = await run('npm', args, { cwd: work, timeoutMs: INSTALL_TIMEOUT });
    if (code !== 0) {
      const output = `${stdout}\n${stderr}`.trim().slice(-4000);
      if (/\b(?:E404|ETARGET)\b/.test(output)) {
        throw new PostsError('not-on-npm', `${name} ${version} is not on npm.`, { name, version });
      }
      throw new PostsError('install-failed', `npm cannot install ${name} ${version}.`, { output });
    }
    // The folder gets its name at the end, so it is always complete.
    await rename(work, target);
    return target;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
