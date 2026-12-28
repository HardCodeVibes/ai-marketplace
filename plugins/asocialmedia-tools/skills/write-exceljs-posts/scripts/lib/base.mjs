// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// What all parts of the skill need: its error, its settings and the start of programs.

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export class PostsError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'PostsError';
    this.code = code;
    this.details = details;
  }
}

// "~" at the start of a path means the home folder.
export const expandHome = (path, homeDir = homedir()) =>
  path === '~' || path.startsWith('~/') ? join(homeDir, path.slice(1)) : path;

export async function loadConfig({ homeDir } = {}) {
  const config = JSON.parse(await readFile(new URL('../../config.json', import.meta.url), 'utf8'));
  return {
    ...config,
    cacheDir: expandHome(config.cacheDir, homeDir),
    // The browser and the system libraries of AI ToolBelt. This skill only reads them.
    demosDir: expandHome(config.demosDir, homeDir),
    // The browsers of Playwright. This skill only reads them, too.
    browsersDir: expandHome(config.browsersDir, homeDir),
  };
}

// The programs that run now. After a stop, no new one starts.
const running = new Set();
let isStopped = false;
const stopped = () => new PostsError('stopped', 'The command was stopped before its end.');

// Ends the running programs. Each run() still waits until its program is gone, so it can clean up.
export function stopPrograms() {
  isStopped = true;
  for (const child of running) child.kill('SIGTERM');
}

// Runs a program without a shell. env is added to the environment of this process.
// With cleanEnv, the program gets only env.
// A program that ends with an error code is not an error here: the caller reads the code.
export function run(file, args, { cwd, env, cleanEnv = false, timeoutMs = 60_000 } = {}) {
  const options = {
    cwd,
    env: cleanEnv ? { ...env } : { ...process.env, ...env },
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  };
  return new Promise((resolve, reject) => {
    if (isStopped) return reject(stopped());
    const child = execFile(file, args, options, (error, stdout, stderr) => {
      running.delete(child);
      if (isStopped) return reject(stopped());
      if (!error) return resolve({ code: 0, stdout, stderr });
      // A program can answer the end of its time with an exit code of its own.
      const isTimeout = error.killed && typeof error.code !== 'string';
      if (typeof error.code === 'number' && !isTimeout) {
        return resolve({ code: error.code, stdout, stderr });
      }
      reject(startError(error, { file, cwd, timeoutMs, isTimeout, stderr: stderr.slice(-4000) }));
    });
    running.add(child);
  });
}

// Runs one step that must work. The error has the end of the output, because the reason is there.
export async function runStep(run, { code, message, details }, file, args, options) {
  const result = await run(file, args, options);
  if (result.code === 0) return result;
  const output = `${result.stdout}\n${result.stderr}`.trim().slice(-4000);
  throw new PostsError(code, message, { ...details, output });
}

// The program did not start, or it did not end by itself.
function startError(error, { file, cwd, timeoutMs, isTimeout, stderr }) {
  if (isTimeout) {
    const message = `${file} did not end after ${timeoutMs / 1000} seconds.`;
    return new PostsError('timeout', message, { file, stderr });
  }
  if (typeof error.code === 'string' && error.syscall) {
    const folder = cwd ? ` and the folder ${cwd}` : '';
    const message = `Cannot start ${file} (${error.code}). Check the program${folder}.`;
    return new PostsError('start-failed', message, { file, cwd });
  }
  const reason = error.signal ?? error.code;
  return new PostsError('program-failed', `${file} stopped (${reason}).`, { file, stderr });
}
