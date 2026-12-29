// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

import { main } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/posts.mjs';
import { loadConfig, PostsError, run } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
import { compareTags, findRange, groupOf, parseTag, readChanges, shortTag } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/range.mjs';
import { readRelease } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/release.mjs';

const TAGS = ['webui-v1.0.0', 'webui-v1.1.0', 'webui-v1.2.0'];
// Month 11 is December. The time is local time.
const NOW = new Date(2026, 11, 29, 14, 30);

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'es-posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

const code = (expected) => (error) => error instanceof PostsError && error.code === expected;

// A repository with the three tags, a tag of something else, and one commit after the newest tag.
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
  const commit = async (subject, files, tag) => {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), content);
    }
    await git('add', '--all');
    await git('commit', '--quiet', '-m', subject);
    if (tag) await git('tag', tag);
  };
  await git('init', '--quiet', '-b', 'main');
  await commit('feat: web UI', { 'webui/main.go': 'one' }, 'webui-v1.0.0');
  await commit(
    'feat(webui): review of an upload',
    {
      'webui/main.go': 'two',
      'webui/main_test.go': 'two',
      'provision/common/base-10-packages.sh': 'two',
      'provision/vm/app-20-flycast.sh': 'two',
      'docs/superpowers/specs/2026-12-17-ux-design.md': 'two',
      'scripts/demos/scenes/upload.mjs': 'two',
      'scripts/demos/scenes/tv.sh': 'two',
    },
    'webui-v1.1.0',
  );
  await commit('docs: move', { 'README.md': 'three' }, 'webui-v1.2.0');
  await commit('docs: later', { 'README.md': 'four' }, 'v9.0.0');
  return dir;
}

describe('tags', () => {
  test('all three forms name the same tag', () => {
    for (const text of ['webui-v1.2.0', 'v1.2.0', '1.2.0']) assert.equal(parseTag(text), 'webui-v1.2.0');
    for (const text of ['webui-1.2.0', 'v1.2', 'webui-v1.2.0-rc1', '']) assert.equal(parseTag(text), null, text);
  });

  test('the short form has no prefix', () => {
    assert.equal(shortTag('webui-v1.2.0'), 'v1.2.0');
  });

  test('compareTags sorts by number, not by text', () => {
    assert.ok(compareTags('webui-v1.10.0', 'webui-v1.9.0') > 0);
    assert.ok(compareTags('webui-v1.9.0', 'webui-v1.10.0') < 0);
    assert.equal(compareTags('webui-v1.9.0', 'webui-v1.9.0'), 0);
  });

  test('other tags do not count', () => {
    const tags = ['v9.0.0', 'webui-v1.10.0', 'webui-v1.9.0', 'webui-v1.2.0'];
    assert.deepEqual(findRange(tags, []), { from: 'webui-v1.9.0', to: 'webui-v1.10.0' });
  });

  test('findRange gives the range for one and two values', () => {
    assert.deepEqual(findRange(TAGS, ['1.0.0']), { from: 'webui-v1.0.0', to: 'webui-v1.2.0' });
    assert.deepEqual(findRange(TAGS, ['v1.0.0', 'webui-v1.1.0']), { from: 'webui-v1.0.0', to: 'webui-v1.1.0' });
  });

  test('findRange names each problem', () => {
    assert.throws(() => findRange(TAGS, ['1.9.9']), (error) => {
      assert.deepEqual(error.details.tags, TAGS);
      return code('unknown-tag')(error);
    });
    assert.throws(() => findRange(TAGS, ['1.2.0']), code('same-tag'));
    assert.throws(() => findRange(TAGS, ['1.2.0', '1.1.0']), code('wrong-order'));
    assert.throws(() => findRange(TAGS, ['1.0.0', '1.1.0', '1.2.0']), code('usage'));
    assert.throws(() => findRange(TAGS, ['abc']), code('usage'));
    assert.throws(() => findRange(['webui-v1.0.0', 'v2.0.0'], []), code('no-range'));
  });
});

test('each file has the group that says how it reaches people', () => {
  const expected = {
    'webui/internal/web/server.go': 'update',
    'webui/internal/web/server_test.go': 'project',
    'webui/internal/names/testdata/a.txt': 'project',
    'package/etc/a.conf': 'update',
    'package/base-packages/rpi4.list': 'project',
    'builder/lib/package.sh': 'update',
    'builder/lib/image.sh': 'image',
    'provision/common/base-20-retropie.sh': 'image',
    'provision/rpi4/modules.list': 'image',
    'provision/vm/modules.list': 'vm',
    'overlay/boot-template/emulationstation.txt.example': 'image',
    'controllers/templates/ds4-bt.xml': 'image',
    'build.sh': 'image',
    'build.conf.example': 'image',
    'README.md': 'project',
    'scripts/demos/play.mjs': 'project',
    'test/bats/priv.bats': 'project',
  };
  for (const [path, group] of Object.entries(expected)) assert.equal(groupOf(path), group, path);
});

test('loadConfig gives the folders, with the home folder for ~', async () => {
  const config = await loadConfig();
  assert.equal(config.cacheDir, join(homedir(), '.cache/es-builder-posts'));
  assert.equal(config.demosDir, join(homedir(), '.cache/es-builder-demos'));
});

const release = JSON.parse(await readFile(new URL('fixtures/es-builder-release.json', import.meta.url), 'utf8'));
const answer = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('readRelease', () => {
  const tag = 'webui-v1.2.1';
  const read = async (fetch) => readRelease({ config: await loadConfig(), tag, fetch });

  test('is ready when the file for the Raspberry Pi is there', async () => {
    assert.deepEqual(await read(answer(200, release)), { state: 'ready', url: release.html_url });
  });

  test('asks for the tag without a login', async () => {
    const calls = [];
    await read(async (url, options) => {
      calls.push([String(url), new Headers(options?.headers).has('authorization'), options?.method ?? 'GET']);
      return new Response(JSON.stringify(release));
    });
    const url = 'https://api.github.com/repos/HardCodeVibes/es-builder/releases/tags/webui-v1.2.1';
    assert.deepEqual(calls, [[url, false, 'GET']]);
  });

  test('names a missing file and a file that is not uploaded yet', async () => {
    const [pi, ...others] = release.assets;
    for (const assets of [others, [{ ...pi, state: 'starter' }, ...others]]) {
      assert.equal((await read(answer(200, { ...release, assets }))).state, 'no-file');
    }
  });

  test('names a missing release', async () => {
    assert.equal((await read(answer(404, { message: 'Not Found' }))).state, 'no-release');
  });

  test('gives a reason when GitHub does not answer well', async () => {
    const offline = async () => {
      throw new TypeError('fetch failed');
    };
    for (const fetch of [answer(403, {}), answer(200, '<html>'), offline]) {
      const { state, reason } = await read(fetch);
      assert.equal(state, 'unknown');
      assert.match(reason, /\w.*\.$/);
    }
  });
});

describe('with a repository', () => {
  let config;
  before(async () => {
    config = { ...(await loadConfig()), repoDir: await createRepo(), aitoolsDir: await tempDir() };
  });

  async function call(args, deps = {}) {
    let text = '';
    const write = (chunk) => (text += chunk);
    const exitCode = await main(args, { config, now: () => NOW, write, fetch: answer(404, {}), ...deps });
    return { exitCode, output: JSON.parse(text) };
  }

  test('readChanges gives the commits, groups, new specs and new scenes', async () => {
    const range = { from: 'webui-v1.0.0', to: 'webui-v1.2.0' };
    const changes = await readChanges({ run, repoDir: config.repoDir, ...range });
    assert.deepEqual(changes.commits.map(({ subject }) => subject), ['docs: move', 'feat(webui): review of an upload']);
    assert.deepEqual(changes.groups.update, ['webui/main.go']);
    assert.deepEqual(changes.groups.image, ['provision/common/base-10-packages.sh']);
    assert.deepEqual(changes.groups.vm, ['provision/vm/app-20-flycast.sh']);
    assert.ok(changes.groups.project.includes('webui/main_test.go'));
    assert.deepEqual(changes.newSpecs, ['docs/superpowers/specs/2026-12-17-ux-design.md']);
    assert.deepEqual(changes.newScenes, ['tv', 'upload']);
    assert.equal(changes.unreleased, 1);
  });

  test('start prints the range, the release and a folder with short tags', async () => {
    const { exitCode, output } = await call(['start', '1.0.0', '1.1.0']);
    assert.equal(exitCode, 0);
    assert.deepEqual([output.from, output.to], ['webui-v1.0.0', 'webui-v1.1.0']);
    assert.deepEqual(output.tags, TAGS);
    assert.equal(output.videoPossible, true);
    assert.equal(output.release.state, 'no-release');
    assert.deepEqual(output.groups.update, ['webui/main.go']);
    assert.equal(output.folder, join(config.aitoolsDir, config.sessionPath, '2026-12-29-1430-v1.0.0-v1.1.0'));
  });

  test('start works without a network', async () => {
    const fetch = async () => {
      throw new TypeError('fetch failed');
    };
    const { exitCode, output } = await call(['start', '--folder', await tempDir()], { fetch });
    assert.deepEqual([exitCode, output.release.state], [0, 'unknown']);
  });

  test('says that there is no video for an old second tag', async () => {
    const old = { ...config, oldestVideoTag: 'webui-v1.2.0' };
    const { output } = await call(['start', '1.0.0', '1.1.0', '--folder', await tempDir()], { config: old });
    assert.equal(output.videoPossible, false);
  });

  test('prints an error as JSON, exits with 1 and creates no folder', async () => {
    const folder = await tempDir();
    for (const [args, expected] of [
      [['1.9.9'], 'unknown-tag'],
      [['1.2.0'], 'same-tag'],
      [['1.2.0', '1.0.0'], 'wrong-order'],
      [['abc'], 'usage'],
    ]) {
      const { exitCode, output } = await call(['start', ...args, '--folder', folder]);
      assert.deepEqual([exitCode, output.ok, output.code], [1, false, expected]);
    }
    assert.deepEqual(await readdir(folder), []);
    const missing = { ...config, aitoolsDir: join(folder, 'missing') };
    assert.equal((await call(['start'], { config: missing })).output.code, 'no-folder');
  });

  test('a second session gets its own folder', async () => {
    const folder = await tempDir();
    await call(['start', '--folder', folder]);
    await call(['start', '--folder', folder]);
    assert.deepEqual((await readdir(folder)).sort(), ['2026-12-29-1430-v1.1.0-v1.2.0', '2026-12-29-1430-v1.1.0-v1.2.0-2']);
  });

  test('rejects an unknown command and an unknown option', async () => {
    assert.equal((await call(['stop'])).output.code, 'usage');
    assert.equal((await call(['start', '--all'])).output.code, 'usage');
  });
});
