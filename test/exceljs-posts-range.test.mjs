// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

import { main } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/posts.mjs';
import { loadConfig, run } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/base.mjs';
import { readRegistry } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/npm.mjs';
import { compareTags, findRange, parseTag, readChanges } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/range.mjs';

const TAGS = ['v5.0.0-rc0', 'v5.0.0-rc1', 'v5.0.1', 'v5.0.2', 'v5.0.10'];
// Month 11 is December. The time is local time.
const NOW = new Date(2026, 11, 28, 14, 30);
const BASED = 'Based on https://github.com/exceljs/exceljs/pull/3129';

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'exceljs-posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

// A repository with one commit for each tag, and one commit after the newest tag.
async function createRepo() {
  const dir = await tempDir();
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  const git = (...args) => promisify(execFile)('git', args, { cwd: dir, env });
  await git('init', '--quiet');
  for (const name of [...TAGS, null]) {
    await writeFile(join(dir, 'lib.js'), `// ${name}\n`);
    await git('add', '--all');
    await git('commit', '--quiet', '-m', `fix: change for ${name}`, '-m', BASED);
    if (name) await git('tag', name);
  }
  return dir;
}

// The part of the npm registry that the script reads.
const VERSIONS = {
  exceljs: {
    'dist-tags': { latest: '4.4.0', prerelease: '4.4.1-prerelease.0' },
    versions: { '4.4.0': {}, '4.4.1-prerelease.0': {} },
    time: { '4.4.0': '2023-10-19T19:49:55.669Z', '4.4.1-prerelease.0': '2024-12-20T00:00:00.000Z' },
  },
  '@hardcodevibes/exceljs': {
    'dist-tags': { latest: '5.0.2' },
    versions: { '5.0.1': {}, '5.0.2': {} },
    time: {},
  },
};
const fetchFake = async (url) => {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  return { ok: true, json: async () => VERSIONS[name] };
};

describe('tags', () => {
  test('reads final tags and rc tags', () => {
    assert.equal(parseTag('5.0.0-rc0'), 'v5.0.0-rc0');
    assert.equal(parseTag('v5.0.1'), 'v5.0.1');
    for (const text of ['v5.0.0-beta.1', 'v5.0', 'main', '']) assert.equal(parseTag(text), null, text);
  });

  test('sorts an rc tag before its final version', () => {
    assert.ok(compareTags('v5.0.0-rc1', 'v5.0.0-rc0') > 0);
    assert.ok(compareTags('v5.0.0-rc10', 'v5.0.0-rc9') > 0);
    assert.ok(compareTags('v5.0.0-rc1', 'v5.0.0') < 0);
    assert.ok(compareTags('v5.0.10', 'v5.0.9') > 0);
    assert.equal(compareTags('v5.0.1', 'v5.0.1'), 0);
  });

  test('uses rc tags only when the call names them', () => {
    const tags = ['v5.0.1', 'v5.0.2', 'v5.0.3-rc0', 'other'];
    assert.deepEqual(findRange(tags, []), { from: 'v5.0.1', to: 'v5.0.2' });
    assert.deepEqual(findRange(tags, ['5.0.1', '5.0.3-rc0']), {
      from: 'v5.0.1',
      to: 'v5.0.3-rc0',
    });
    assert.deepEqual(findRange(TAGS, ['5.0.0-rc0']), { from: 'v5.0.0-rc0', to: 'v5.0.10' });
  });

  test('stops with a clear code', () => {
    const code = (args, tags = TAGS) => {
      try {
        findRange(tags, args);
      } catch (error) {
        return error.code;
      }
      return null;
    };
    assert.equal(code(['1', '2', '3']), 'usage');
    assert.equal(code(['new']), 'usage');
    assert.equal(code(['9.9.9']), 'unknown-tag');
    assert.equal(code(['5.0.1', '5.0.1']), 'same-tag');
    assert.equal(code(['5.0.2', '5.0.1']), 'wrong-order');
    assert.equal(code([], ['v5.0.1']), 'no-range');
    assert.throws(() => findRange(TAGS, ['9.9.9']), (error) => error.details.tags.includes('v5.0.0-rc0'));
  });
});

describe('npm registry', () => {
  const config = { registryUrl: 'https://registry.npmjs.org/', originalPackage: 'exceljs', forkPackage: '@hardcodevibes/exceljs' };

  test('says which versions exist, and gives the last stable release of the original', async () => {
    const result = await readRegistry({ config, from: 'v5.0.1', to: 'v5.0.10', fetch: fetchFake });
    assert.deepEqual(result, { from: true, to: false, original: { version: '4.4.0', date: '2023-10-19' } });
  });

  test('gives null without network', async () => {
    const fetch = async () => {
      throw new TypeError('fetch failed');
    };
    assert.equal(await readRegistry({ config, from: 'v5.0.1', to: 'v5.0.2', fetch }), null);
  });
});

test('run can hide the environment of this process', async () => {
  process.env.SECRET_X = 'secret';
  try {
    const args = ['-p', 'String(process.env.SECRET_X)'];
    assert.equal((await run(process.execPath, args)).stdout.trim(), 'secret');
    const hidden = await run(process.execPath, args, { cleanEnv: true, env: { PATH: process.env.PATH } });
    assert.equal(hidden.stdout.trim(), 'undefined');
  } finally {
    delete process.env.SECRET_X;
  }
});

describe('start', () => {
  let repoDir;
  before(async () => {
    repoDir = await createRepo();
  });

  async function start(...args) {
    const aitoolsDir = await tempDir();
    let output = '';
    const exitCode = await main(['start', ...args], {
      config: { ...(await loadConfig()), repoDir, aitoolsDir },
      now: () => NOW,
      fetch: fetchFake,
      write: (chunk) => (output += chunk),
    });
    return { exitCode, aitoolsDir, ...JSON.parse(output) };
  }

  test('reads the commits with their text, and the commits after the newest tag', async () => {
    const changes = await readChanges({ run, repoDir, from: 'v5.0.1', to: 'v5.0.10' });
    assert.deepEqual(changes.commits.map(({ subject }) => subject), ['fix: change for v5.0.10', 'fix: change for v5.0.2']);
    assert.equal(changes.commits[0].body, BASED);
    assert.match(changes.commits[1].sha, /^[0-9a-f]{40}$/);
    assert.deepEqual(changes.files, ['lib.js']);
    assert.equal(changes.unreleased, 1);
  });

  test('gives the range, the npm data and a new folder', async () => {
    const result = await start('5.0.1', '5.0.2');
    assert.equal(result.exitCode, 0);
    assert.equal(result.folder, join(result.aitoolsDir, 'social-media/exceljs/2026-12-28-1430-v5.0.1-v5.0.2'));
    assert.deepEqual(await readdir(result.folder), []);
    assert.deepEqual(result.npm, { from: true, to: true, original: { version: '4.4.0', date: '2023-10-19' } });
    assert.equal(result.commits.length, 1);
  });

  test('a wrong range creates no folder', async () => {
    const result = await start('9.9.9');
    assert.equal(result.exitCode, 1);
    assert.equal(result.code, 'unknown-tag');
    assert.deepEqual(await readdir(result.aitoolsDir), []);
  });

  test('takes another folder', async () => {
    const parent = join(await tempDir(), 'other');
    await mkdir(parent);
    const result = await start('--folder', parent);
    assert.equal(result.folder, join(parent, '2026-12-28-1430-v5.0.2-v5.0.10'));
  });
});
