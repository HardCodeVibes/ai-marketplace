// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Only one setup, recording or film at a time: they share the copy, the recordings and work folders.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PostsError } from './base.mjs';

function isAlive(pid) {
  // A lock with the id of this process is from an old process that had the same id.
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // The process exists, but it belongs to another user.
    return error.code === 'EPERM';
  }
}

async function takeLock(lock) {
  for (;;) {
    try {
      await writeFile(lock, String(process.pid), { flag: 'wx' });
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const pid = Number(await readFile(lock, 'utf8').catch(() => ''));
    if (isAlive(pid)) {
      const message = `Another command of this skill is still running (process ${pid}). Wait until it ends, then call again.`;
      throw new PostsError('busy', message, { pid, lock });
    }
    // That process ended without removing its lock.
    await rm(lock, { force: true });
  }
}

export async function withLock(config, work) {
  await mkdir(config.cacheDir, { recursive: true });
  const lock = join(config.cacheDir, 'lock');
  await takeLock(lock);
  try {
    return await work();
  } finally {
    await rm(lock, { force: true });
  }
}
