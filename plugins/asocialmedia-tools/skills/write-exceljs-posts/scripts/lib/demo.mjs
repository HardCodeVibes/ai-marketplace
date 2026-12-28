// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Runs the demo of a session with the published packages. The picture shows only what is measured here.

import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PostsError } from './base.mjs';
import { installPackage, versionOf } from './npm.mjs';

export const DEMO = 'demo.cjs';
export const RESULT = 'result.json';
const RUNNER = fileURLToPath(new URL('../runner.cjs', import.meta.url));

export const hashOf = (source) => createHash('sha256').update(source).digest('hex');

// Gives null for a missing file.
export async function readOptional(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// The lines between the two marks, without their common indentation.
export function readShownCode(source) {
  const lines = source.split(/\r?\n/);
  const [start, end] = ['start', 'end'].map((name) =>
    lines.findIndex((line) => line.trim() === `// show:${name}`),
  );
  const code = start < 0 ? [] : lines.slice(start + 1, Math.max(end, 0));
  const filled = code.filter((line) => line.trim());
  if (filled.length === 0) {
    const message = `${DEMO} needs code between "// show:start" and "// show:end".`;
    throw new PostsError('show-lines', message);
  }
  const indentation = Math.min(...filled.map((line) => line.search(/\S/)));
  return code.map((line) => line.slice(indentation).trimEnd());
}

// A program that hangs or needs too much memory is a result here, because a fix can be about this.
export async function runDemo({ run, demo, packageFolder, timeoutMs = 30_000, memoryMb = 512 }) {
  // Next to node_modules, require('exceljs') finds this package.
  const copy = join(packageFolder, DEMO);
  await copyFile(demo, copy);
  const work = await mkdtemp(join(tmpdir(), 'exceljs-demo-'));
  // The error file is not in the folder that the demo sees as its own.
  const errorFile = `${work}.error`;
  try {
    const args = [`--max-old-space-size=${memoryMb}`, RUNNER, copy, errorFile];
    // The demo gets no secrets from the environment.
    const env = { PATH: process.env.PATH, HOME: work };
    const { stdout } = await run(process.execPath, args, { cwd: work, env, cleanEnv: true, timeoutMs });
    const error = await readOptional(errorFile);
    if (error !== null) return { kind: 'error', text: error };
    // Node.js ends at once when a promise never gets a result and nothing else runs.
    if (stdout === '') return { kind: 'silent', text: 'The program ended without a result' };
    return { kind: 'output', text: stdout.trimEnd() };
  } catch (error) {
    if (error.code === 'timeout') {
      return { kind: 'timeout', text: `No result after ${timeoutMs / 1000} seconds` };
    }
    if (/heap out of memory/.test(error.details?.stderr)) {
      return { kind: 'memory', text: `Out of memory (limit ${memoryMb} MB)` };
    }
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(errorFile, { force: true });
  }
}

const isSame = (a, b) => a.kind === b.kind && a.text === b.text;

// The original is the better "before", because its users are the readers.
// But FROM must have the problem, too. Else the change is not in the range.
export function chooseBefore({ original, from, to }) {
  if (isSame(from, to)) {
    const message = 'Both git tags give the same result. This change is not in the range, or the demo does not show it.';
    throw new PostsError('no-difference', message, { original, from, to });
  }
  return isSame(original, to) ? 'from' : 'original';
}

// Everything that the picture shows must be free of paths of this computer.
function checkPaths(text, { config, place }) {
  const paths = [homedir(), config.cacheDir, tmpdir(), '/workspace'];
  const path = paths.find((entry) => text.includes(entry));
  if (path) {
    throw new PostsError('private-path', `${place} has a path of this computer.`, { path, text });
  }
}

function checkResult({ kind, text }, { config, label }) {
  // An empty text cannot be seen in the picture.
  if (kind === 'output' && !text) {
    throw new PostsError('no-output', `The demo prints an empty text with ${label}.`, { label });
  }
  checkPaths(text, { config, place: `The result with ${label}` });
}

// Runs the demo twice with one package. A picture must not depend on chance.
async function measure({ run, config, demo, name, version }) {
  const label = `${name} ${version}`;
  const packageFolder = await installPackage({ run, config, name, version });
  const first = await runDemo({ run, demo, packageFolder });
  const second = await runDemo({ run, demo, packageFolder });
  if (!isSame(first, second)) {
    throw new PostsError('unstable', `Two runs with ${label} give different results.`, { first, second });
  }
  checkResult(first, { config, label });
  return { package: name, version, ...first };
}

export async function measureDemo({ run, config, folder, from, to }) {
  const demo = join(folder, DEMO);
  const target = join(folder, RESULT);
  const source = await readOptional(demo);
  if (source === null) throw new PostsError('no-demo', `There is no ${DEMO} in ${folder}.`, { folder });
  const code = readShownCode(source);
  checkPaths(code.join('\n'), { config, place: 'The shown code' });
  // An old result must not stay when this run fails.
  await rm(target, { force: true });
  const { originalPackage, originalVersion, forkPackage } = config;
  const context = { run, config, demo };
  const results = {
    to: await measure({ ...context, name: forkPackage, version: versionOf(to) }),
  };
  if (results.to.kind === 'silent') {
    const message = `The demo prints nothing with ${forkPackage} ${versionOf(to)}.`;
    throw new PostsError('no-output', message, { result: results.to });
  }
  if (results.to.kind !== 'output') {
    const message = `The demo does not work with ${forkPackage} ${versionOf(to)}. If this error is the wanted result, catch it and print its message.`;
    throw new PostsError('demo-broken', message, { result: results.to });
  }
  results.from = await measure({ ...context, name: forkPackage, version: versionOf(from) });
  results.original = await measure({ ...context, name: originalPackage, version: originalVersion });
  const before = results[chooseBefore(results)];
  const result = { demo: hashOf(source), code, before, after: results.to };
  await writeFile(target, `${JSON.stringify(result, null, 2)}\n`);
  return result;
}
