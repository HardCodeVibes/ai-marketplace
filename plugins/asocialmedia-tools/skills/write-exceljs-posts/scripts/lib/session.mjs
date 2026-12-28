// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The folder of one session, for the posts and the picture.

import { mkdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { expandHome, PostsError } from './base.mjs';

const two = (number) => String(number).padStart(2, '0');

// The local time, for example 2026-12-28-1430.
const stamp = (date) =>
  [
    date.getFullYear(),
    two(date.getMonth() + 1),
    two(date.getDate()),
    two(date.getHours()) + two(date.getMinutes()),
  ].join('-');

// The local time for the name of a file, for example 20261228143005.
export const fileStamp = (date) =>
  stamp(date).replaceAll('-', '') + two(date.getSeconds());

async function isFolder(path) {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

// The folder for all sessions. A given folder wins.
async function parentFolder(config, folder) {
  if (folder) return resolve(expandHome(folder));
  if (!(await isFolder(config.aitoolsDir))) {
    throw new PostsError(
      'no-folder',
      `There is no folder ${config.aitoolsDir}. Ask for a folder and give it with --folder.`,
      { aitoolsDir: config.aitoolsDir },
    );
  }
  return join(config.aitoolsDir, config.sessionPath);
}

// Gives the path of a new folder. It never uses an old one.
export async function createSession({ config, from, to, now, folder }) {
  const parent = await parentFolder(config, folder);
  const name = join(parent, `${stamp(now)}-${from}-${to}`);
  try {
    await mkdir(parent, { recursive: true });
    for (let number = 1; ; number += 1) {
      const path = number === 1 ? name : `${name}-${number}`;
      try {
        await mkdir(path);
        return path;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
  } catch (error) {
    throw new PostsError('file', `Cannot create a folder in ${parent} (${error.code}).`, { parent });
  }
}
