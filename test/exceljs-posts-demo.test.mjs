// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/posts.mjs';
import { loadConfig, run } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/base.mjs';
import { chooseBefore, readShownCode, runDemo } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/demo.mjs';
import { installPackage } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/npm.mjs';

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'exceljs-posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

// A package folder whose exceljs only exports a value.
async function fakePackage(folder, value) {
  const dir = join(folder, 'node_modules/exceljs');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.js'), `module.exports = ${JSON.stringify(value)};\n`);
  return folder;
}

const shown = (code) => `const value = require('exceljs');\n// show:start\n${code}\n// show:end\n`;

describe('readShownCode', () => {
  test('gives the lines between the marks without their common indentation', () => {
    assert.deepEqual(readShownCode('x\n  // show:start\n  a;\n    b;\n\n  c;\n  // show:end\n'), ['a;', '  b;', '', 'c;']);
  });

  test('needs both marks in the right order, and code between them', () => {
    for (const source of ['a;', '// show:start\na;', '// show:end\na;\n// show:start', '// show:start\n\n// show:end']) {
      assert.throws(() => readShownCode(source), { code: 'show-lines' }, source);
    }
  });
});

test('chooseBefore prefers the original, but only for a change in the range', () => {
  const [a, b] = ['a', 'b'].map((text) => ({ kind: 'output', text }));
  assert.equal(chooseBefore({ original: a, from: a, to: b }), 'original');
  assert.equal(chooseBefore({ original: b, from: a, to: b }), 'from');
  assert.throws(() => chooseBefore({ original: a, from: b, to: b }), { code: 'no-difference' });
  // The same text can be an error or an output.
  assert.equal(chooseBefore({ original: { kind: 'error', text: 'b' }, from: a, to: b }), 'original');
});

describe('runDemo', () => {
  async function result(code, options) {
    const packageFolder = await fakePackage(await tempDir(), 'hello');
    const demo = join(await tempDir(), 'demo.cjs');
    await writeFile(demo, code);
    return runDemo({ run, demo, packageFolder, ...options });
  }

  test('gives the printed text', async () => {
    assert.deepEqual(await result("console.log(require('exceljs'));"), { kind: 'output', text: 'hello' });
  });

  test('gives the name and the message of an error', async () => {
    const wanted = { kind: 'error', text: 'TypeError: x' };
    assert.deepEqual(await result("throw new TypeError('x');"), wanted);
    assert.deepEqual(await result("Promise.reject(new TypeError('x'));"), wanted);
  });

  test('a program that never ends is a result', async () => {
    assert.deepEqual(await result('for (;;);', { timeoutMs: 500 }), { kind: 'timeout', text: 'No result after 0.5 seconds' });
  });

  test('a program that needs too much memory is a result', async () => {
    const code = 'const all = []; for (;;) all.push(new Array(1000).fill(0).map(() => ({})));';
    assert.deepEqual(await result(code, { memoryMb: 64 }), { kind: 'memory', text: 'Out of memory (limit 64 MB)' });
  });

  test('a program that waits for nothing ends at once, and this is a result', async () => {
    const wanted = { kind: 'silent', text: 'The program ended without a result' };
    assert.deepEqual(await result('new Promise(() => {}).then(console.log);'), wanted);
    assert.deepEqual(await result("console.log('');"), { kind: 'output', text: '' });
  });

  test('hides the environment', async () => {
    process.env.SECRET_X = 'secret';
    try {
      assert.equal((await result('console.log(process.env.SECRET_X);')).text, 'undefined');
    } finally {
      delete process.env.SECRET_X;
    }
  });
});

describe('installPackage', () => {
  const PACKAGE = { name: '@hardcodevibes/exceljs', version: '5.0.2' };

  test('installs under the name exceljs, without scripts, and only once', async () => {
    const config = { ...(await loadConfig()), cacheDir: await tempDir() };
    const calls = [];
    const fake = async (file, args, { cwd }) => {
      calls.push([file, ...args]);
      await fakePackage(cwd, 'new');
      return { code: 0, stdout: '', stderr: '' };
    };
    const folder = await installPackage({ run: fake, config, ...PACKAGE });
    assert.equal(folder, join(config.cacheDir, 'packages/fork-5.0.2'));
    assert.ok(existsSync(join(folder, 'node_modules/exceljs/index.js')));
    assert.equal(await installPackage({ run: fake, config, ...PACKAGE }), folder);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].includes('--ignore-scripts'));
    assert.ok(calls[0].includes('exceljs@npm:@hardcodevibes/exceljs@5.0.2'));
  });

  test('a failed installation leaves no package', async () => {
    const config = { ...(await loadConfig()), cacheDir: await tempDir() };
    const fails = (stderr) => async () => ({ code: 1, stdout: '', stderr });
    const install = (stderr) => installPackage({ run: fails(stderr), config, ...PACKAGE });
    await assert.rejects(install('npm error code ETARGET'), { code: 'not-on-npm' });
    await assert.rejects(install('npm error code E404'), { code: 'not-on-npm' });
    await assert.rejects(install('npm error code ENOTFOUND'), { code: 'install-failed' });
    assert.deepEqual(await readdir(join(config.cacheDir, 'packages')), []);
  });
});

describe('the command demo', () => {
  async function demo(code, values = { original: 'old', from: 'old', to: 'new' }, args = ['5.0.1', '5.0.2']) {
    const config = { ...(await loadConfig()), cacheDir: await tempDir() };
    const packages = join(config.cacheDir, 'packages');
    await fakePackage(join(packages, 'original-4.4.0'), values.original);
    await fakePackage(join(packages, 'fork-5.0.1'), values.from);
    await fakePackage(join(packages, 'fork-5.0.2'), values.to);
    const folder = await tempDir();
    if (code) await writeFile(join(folder, 'demo.cjs'), code);
    let output = '';
    await main(['demo', folder, ...args], { config, write: (chunk) => (output += chunk) });
    const file = join(folder, 'result.json');
    return { ...JSON.parse(output), saved: existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : null };
  }

  test('writes the measured result', async () => {
    const code = shown('  console.log(value);');
    const { ok, saved } = await demo(code);
    assert.equal(ok, true);
    assert.deepEqual(saved, {
      demo: createHash('sha256').update(code).digest('hex'),
      code: ['console.log(value);'],
      before: { package: 'exceljs', version: '4.4.0', kind: 'output', text: 'old' },
      after: { package: '@hardcodevibes/exceljs', version: '5.0.2', kind: 'output', text: 'new' },
    });
  });

  test('shows the older fork when the original has no problem', async () => {
    const { saved } = await demo(shown('console.log(value);'), { original: 'new', from: 'old', to: 'new' });
    assert.equal(saved.before.package, '@hardcodevibes/exceljs');
    assert.equal(saved.before.version, '5.0.1');
  });

  test('an old version that never gives a result is a good "before"', async () => {
    const wait = shown("const wait = value === 'old' ? new Promise(() => {}) : Promise.resolve(value);\nwait.then(console.log);");
    const { ok, saved } = await demo(wait);
    assert.equal(ok, true);
    assert.equal(saved.before.kind, 'silent');
    assert.equal(saved.after.text, 'new');
  });

  test('stops when the demo cannot be a proof', async () => {
    const print = shown('console.log(value);');
    const code = async (...args) => {
      const { code: found, saved } = await demo(...args);
      assert.equal(saved, null);
      return found;
    };
    assert.equal(await code(null), 'no-demo');
    assert.equal(await code('console.log(1);'), 'show-lines');
    assert.equal(await code(print, { original: 'old', from: 'new', to: 'new' }), 'no-difference');
    assert.equal(await code(shown('console.log(value, process.hrtime.bigint());')), 'unstable');
    assert.equal(await code(shown('console.log(value, __dirname);')), 'private-path');
    assert.equal(await code(shown('')+shown('value;')), 'show-lines');
    assert.equal(await code(shown('// from /workspace/exceljs/a.xlsx\nconsole.log(value);')), 'private-path');
    assert.equal(await code(shown('value;')), 'no-output');
    assert.equal(await code(shown("console.log(value === 'old' ? '' : value);")), 'no-output');
    assert.equal(await code(shown("if (value === 'new') throw new Error('x'); console.log(value);")), 'demo-broken');
    assert.equal(await code(print, undefined, ['5.0.1']), 'usage');
  });
});
