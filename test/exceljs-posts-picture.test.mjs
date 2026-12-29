// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/posts.mjs';
import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/base.mjs';
import { hashOf } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/demo.mjs';
import { buildPicture, checkPicture } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/picture.mjs';

const page = new URL('../plugins/asocialmedia-tools/skills/write-exceljs-posts/picture/', import.meta.url);
const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'exceljs-posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

const base = await loadConfig();
const DEMO = 'console.log(1);\n';
const PICTURE = { title: ['Your part numbers', 'stay as they are'] };
const result = (before = 'partA1', after = 'part_x0041_1', code = ["cell.value = 'part_x0041_1';"]) => ({
  demo: hashOf(DEMO),
  code,
  before: { package: 'exceljs', version: '4.4.0', kind: 'output', text: before },
  after: { package: '@hardcodevibes/exceljs', version: '5.0.6', kind: 'output', text: after },
});
const build = (picture, data = result()) => buildPicture(picture, data, base);
const rules = (picture, data) => build(picture, data).problems.map(({ rule }) => rule);

describe('buildPicture', () => {
  test('takes code, output and labels only from the result', () => {
    assert.deepEqual(build(PICTURE), {
      problems: [],
      data: {
        title: PICTURE.title,
        code: ["cell.value = 'part_x0041_1';"],
        before: { label: 'exceljs 4.4.0', rows: ['partA1'] },
        after: { label: '@hardcodevibes/exceljs 5.0.6', rows: ['part_x0041_1'] },
        alias: { label: 'Keep your imports:', command: 'npm install exceljs@npm:@hardcodevibes/exceljs' },
        address: 'kloubi-l.ink/exceljs',
        project: 'Part of HardCodeVibes\nkloubi-l.ink/hardcodevibes',
      },
    });
  });

  test('wraps a long line, and loses no character', () => {
    const text = "TypeError: Cannot read properties of undefined (reading 'comments')";
    const { data, problems } = build(PICTURE, result(text));
    assert.deepEqual(problems, []);
    assert.equal(data.before.rows.length, 2);
    assert.equal(data.before.rows.join(''), text);
    assert.equal(build(PICTURE, result('x'.repeat(97))).data.before.rows.length, 3);
  });

  test('shows chosen lines and marks what is left out', () => {
    const six = '1\n2\n3\n4\n5\n6';
    assert.deepEqual(rules(PICTURE, result('x', six)), ['rows']);
    const { data, problems } = build({ ...PICTURE, lines: { after: [1, 5] } }, result('x', '1\n2\n3\n4\n5'));
    assert.deepEqual(problems, []);
    assert.deepEqual(data.after.rows, ['1', '...', '5']);
    assert.deepEqual(build({ ...PICTURE, lines: { after: [2] } }, result('x', six)).data.after.rows, ['...', '2', '...']);
  });

  test('names what does not fit or is wrong', () => {
    assert.deepEqual(rules({ title: [] }), ['title']);
    assert.deepEqual(rules({ title: ['a', 'b', 'c'] }), ['title']);
    assert.deepEqual(rules({ title: ['x'.repeat(25)] }), ['title']);
    assert.deepEqual(rules({ title: 'text' }), ['title']);
    assert.deepEqual(rules(null), ['title']);
    assert.deepEqual(rules({ ...PICTURE, output: 'invented' }), ['field']);
    assert.deepEqual(rules({ ...PICTURE, lines: { now: [1] } }), ['field']);
    for (const numbers of [[0], [2], [1, 1], ['1'], []]) {
      assert.deepEqual(rules({ ...PICTURE, lines: { before: numbers } }), ['lines'], JSON.stringify(numbers));
    }
    assert.deepEqual(rules(PICTURE, result('a', 'b', ['x'.repeat(49)])), ['code']);
    assert.deepEqual(rules(PICTURE, result('a', 'b', Array(9).fill('x'))), ['code']);
  });
});

// A PNG file with only the bytes that the check reads.
function png(width = 2160, height = 2700) {
  const file = Buffer.alloc(33);
  file.write('\x89PNG\r\n\x1a\n', 'latin1');
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return file;
}

async function session({ demo = DEMO, picture = PICTURE } = {}) {
  const folder = await tempDir();
  await writeFile(join(folder, 'demo.cjs'), demo);
  await writeFile(join(folder, 'result.json'), JSON.stringify(result()));
  await writeFile(join(folder, 'picture.json'), JSON.stringify(picture));
  return folder;
}

// Runs the command picture with a browser that only pretends to draw.
async function draw(folder, { state = 'ok', exitCode = 0, browsers = 1 } = {}) {
  const demosDir = await tempDir();
  await mkdir(join(demosDir, 'system'));
  await writeFile(join(demosDir, 'system/ready'), '/libs/a:/libs/b\n');
  if (browsers > 0) {
    await mkdir(join(demosDir, 'browsers/x'), { recursive: true });
    await writeFile(join(demosDir, 'browsers/x/chrome-headless-shell'), '');
  }
  const cacheDir = await tempDir();
  const calls = [];
  const run = async (file, args, options) => {
    calls.push({ file, args, options });
    if (file === 'npx') return { code: 1, stdout: '', stderr: 'no network' };
    if (exitCode === 0) {
      const target = args.find((arg) => arg.startsWith('--screenshot=')).slice('--screenshot='.length);
      await writeFile(target, png());
    }
    return { code: exitCode, stdout: `<html><body data-state="${state}"></body></html>`, stderr: 'libnspr4.so' };
  };
  let output = '';
  await main(['picture', folder], {
    config: { ...base, demosDir, cacheDir, browsersDir: join(cacheDir, 'none') },
    run,
    now: () => new Date(2026, 11, 28, 14, 30, 5),
    write: (chunk) => (output += chunk),
  });
  const pictures = (await readdir(folder)).filter((name) => name.endsWith('.png'));
  return { ...JSON.parse(output), calls, pictures, cacheDir };
}

describe('the command picture', () => {
  test('draws with the libraries of the cache, and deletes the older picture', async () => {
    const folder = await session();
    await writeFile(join(folder, '20261228120000_exceljs.png'), png());
    const { ok, picture, calls, pictures, cacheDir } = await draw(folder);
    assert.equal(ok, true);
    assert.equal(picture, join(folder, '20261228143005_exceljs.png'));
    assert.deepEqual(pictures, ['20261228143005_exceljs.png']);
    assert.match(calls[0].options.env.LD_LIBRARY_PATH, /^\/libs\/a:\/libs\/b/);
    const data = await readFile(join(cacheDir, 'work/picture/data.js'), 'utf8');
    assert.match(data, /^window\.data = \{.*partA1.*\};\n$/s);
  });

  test('a text that does not fit is an error, and the old picture stays', async () => {
    const folder = await session();
    await writeFile(join(folder, '20261228120000_exceljs.png'), png());
    const { code, details, pictures } = await draw(folder, { state: 'code title' });
    assert.equal(code, 'does-not-fit');
    assert.deepEqual(details.parts, ['code', 'title']);
    assert.deepEqual(pictures, ['20261228120000_exceljs.png']);
  });

  test('needs a result that belongs to the demo', async () => {
    assert.equal((await draw(await session({ demo: 'changed' }))).code, 'no-result');
    const folder = await session();
    await rm(join(folder, 'result.json'));
    assert.equal((await draw(folder)).code, 'no-result');
  });

  test('names the problems of picture.json', async () => {
    const { code, details } = await draw(await session({ picture: { title: [] } }));
    assert.equal(code, 'picture');
    assert.equal(details.problems[0].rule, 'title');
    const folder = await session();
    await writeFile(join(folder, 'picture.json'), '{');
    assert.equal((await draw(folder)).details.problems[0].rule, 'json');
    await rm(join(folder, 'picture.json'));
    assert.equal((await draw(folder)).details.problems[0].rule, 'missing-file');
  });

  test('says when no browser starts', async () => {
    const broken = await draw(await session(), { exitCode: 127 });
    assert.equal(broken.code, 'no-browser');
    assert.match(broken.message, /write-aitoolbelt-posts/);
    assert.match(broken.details.output, /libnspr4/);
    const missing = await draw(await session(), { browsers: 0 });
    assert.equal(missing.code, 'no-browser');
    assert.ok(missing.calls[0].args.includes('chromium-headless-shell'));
  });

  test('says when the page did not finish', async () => {
    assert.equal((await draw(await session(), { state: '' })).code, 'draw-failed');
  });
});

describe('checkPicture', () => {
  const NAME = '20261228143005_exceljs.png';
  async function check(folder) {
    return (await checkPicture(folder, { config: base })).map(({ rule }) => rule);
  }
  async function finished(content = png()) {
    const folder = await session();
    await writeFile(join(folder, NAME), content);
    // The picture is newer than its sources.
    const later = new Date(Date.now() + 5000);
    await utimes(join(folder, NAME), later, later);
    return folder;
  }

  test('accepts a finished picture, and a session without a picture', async () => {
    assert.deepEqual(await check(await finished()), []);
    assert.deepEqual(await check(await tempDir()), []);
  });

  test('finds a missing, wrong or old picture', async () => {
    assert.deepEqual(await check(await session()), ['missing-file']);
    assert.deepEqual(await check(await finished(png(1080, 1350))), ['size']);
    assert.deepEqual(await check(await finished(Buffer.concat([png(), Buffer.alloc(1_000_000)]))), ['bytes']);

    const changed = await finished();
    await writeFile(join(changed, 'demo.cjs'), 'other');
    assert.deepEqual(await check(changed), ['outdated']);

    const newer = await finished();
    const later = new Date(Date.now() + 60_000);
    await utimes(join(newer, 'picture.json'), later, later);
    assert.deepEqual(await check(newer), ['outdated']);
  });
});

test('the page writes texts only as text, and each font has its license', async () => {
  const html = await readFile(new URL('picture.html', page), 'utf8');
  assert.doesNotMatch(html, /innerHTML|insertAdjacentHTML|document\.write/);
  const names = await readdir(new URL('fonts/', page));
  const fonts = names.filter((name) => name.endsWith('.woff2'));
  assert.deepEqual(fonts.sort(), ['archivo.woff2', 'inter.woff2', 'jetbrains-mono.woff2']);
  for (const font of fonts) {
    assert.ok(names.includes(font.replace('.woff2', '-LICENSE.txt')), font);
    assert.ok(html.includes(`fonts/${font}`), font);
  }
});
