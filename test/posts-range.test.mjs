// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { promisify } from 'node:util';

import { main } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/posts.mjs';
import { loadConfig, PostsError, run } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/base.mjs';
import { compareTags, findRange, parseTag, readChanges } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/range.mjs';
import { createSession } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/session.mjs';

const TAGS = ['v1.4.0', 'v1.4.1', 'v1.5.0'];
// Month 11 is December. The time is local time.
const NOW = new Date(2026, 11, 28, 14, 30);
const SESSION = '2026-12-28-1430-v1.4.1-v1.5.0';

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

const CHANGELOG = `# Changelog

## [Unreleased]

- Not out yet.

## [1.5.0] - 2026-12-27

- API tools for agents.

## [1.4.1] - 2026-12-27

- Faster Python scripts.

## [1.4.0] - 2026-12-27

- API workflows.
`;

// A repository with the tags v1.4.0, v1.4.1 and v1.5.0, and one commit after the newest tag.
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
  await commit('feat: workflows', { 'scripts/demos/scenes/api-workflows.ts': 'one' }, 'v1.4.0');
  await commit('fix: fast scripts', { 'src/python.ts': 'two' }, 'v1.4.1');
  await commit(
    'feat: API tools for agents',
    { 'CHANGELOG.md': CHANGELOG, 'scripts/demos/scenes/api-agent.ts': 'three' },
    'v1.5.0',
  );
  await commit('docs: later work', { 'README.md': 'four' });
  return dir;
}

const code = (expected) => (error) => error instanceof PostsError && error.code === expected;

describe('tags', () => {
  test('parseTag accepts a version with and without v', () => {
    assert.equal(parseTag('1.1.0'), 'v1.1.0');
    assert.equal(parseTag('v1.1.0'), 'v1.1.0');
    for (const text of ['abc', 'v1.2', 'v1.2.3-beta', 'vv1.2.3', '1.2.3.4', '']) {
      assert.equal(parseTag(text), null, text);
    }
  });

  test('compareTags sorts by number, not by text', () => {
    assert.ok(compareTags('v1.10.0', 'v1.9.0') > 0);
    assert.ok(compareTags('v1.9.0', 'v1.10.0') < 0);
    assert.equal(compareTags('v1.9.0', 'v1.9.0'), 0);
  });

  test('findRange gives the range for zero, one and two values', () => {
    assert.deepEqual(findRange(TAGS, []), { from: 'v1.4.1', to: 'v1.5.0' });
    assert.deepEqual(findRange(TAGS, ['1.4.0']), { from: 'v1.4.0', to: 'v1.5.0' });
    assert.deepEqual(findRange(TAGS, ['v1.4.0', '1.4.1']), { from: 'v1.4.0', to: 'v1.4.1' });
  });

  test('findRange sorts by version and ignores other tags', () => {
    const tags = ['v1.10.0', 'test', 'v1.2.3-beta', 'v1.9.0', 'v1.8.0', '2.0.0'];
    assert.deepEqual(findRange(tags, []), { from: 'v1.9.0', to: 'v1.10.0' });
  });

  test('findRange names each problem', () => {
    assert.throws(() => findRange(TAGS, ['1.9.9']), (error) => {
      assert.deepEqual(error.details.tags, TAGS);
      return code('unknown-tag')(error);
    });
    assert.throws(() => findRange(TAGS, ['1.5.0']), code('same-tag'));
    assert.throws(() => findRange(TAGS, ['1.4.0', '1.4.0']), code('same-tag'));
    assert.throws(() => findRange(TAGS, ['1.5.0', '1.4.0']), code('wrong-order'));
    assert.throws(() => findRange(TAGS, ['1.4.0', '1.4.1', '1.5.0']), code('usage'));
    assert.throws(() => findRange(TAGS, ['abc']), code('usage'));
    assert.throws(() => findRange(['v1.0.0', 'test'], []), code('no-range'));
  });
});

describe('run', () => {
  test('gives the exit code and long output', async () => {
    const script = "process.stdout.write('x'.repeat(5e6)); process.exitCode = 3;";
    const result = await run(process.execPath, ['-e', script]);
    assert.equal(result.code, 3);
    assert.equal(result.stdout.length, 5e6);
  });

  test('stops with a clear error for a missing program and for a timeout', async () => {
    await assert.rejects(run('no-such-program-here', []), code('start-failed'));
    const sleep = 'setTimeout(() => {}, 10000)';
    await assert.rejects(run(process.execPath, ['-e', sleep], { timeoutMs: 100 }), code('timeout'));
  });
});

test('loadConfig gives the folders, with the home folder for ~', async () => {
  const config = await loadConfig();
  assert.equal(config.cacheDir, join(homedir(), '.cache/aitoolbelt-posts'));
  assert.equal(config.oldestVideoTag, 'v1.1.0');
});

describe('readChanges', () => {
  let repoDir;
  before(async () => {
    repoDir = await createRepo();
  });

  test('gives the changes after the first tag, up to and with the second', async () => {
    const changes = await readChanges({ run, repoDir, from: 'v1.4.0', to: 'v1.5.0' });
    assert.deepEqual(
      changes.commits.map((commit) => commit.subject),
      ['feat: API tools for agents', 'fix: fast scripts'],
    );
    assert.match(changes.commits[0].sha, /^[0-9a-f]{40}$/);
    assert.deepEqual(changes.files.toSorted(), [
      'CHANGELOG.md',
      'scripts/demos/scenes/api-agent.ts',
      'src/python.ts',
    ]);
    assert.deepEqual(changes.newScenes, ['api-agent']);
    assert.equal(changes.unreleased, 1);
  });

  test('gives the changelog sections of the range', async () => {
    const { changelog } = await readChanges({ run, repoDir, from: 'v1.4.0', to: 'v1.5.0' });
    assert.deepEqual(changelog.match(/^## .*$/gm), [
      '## [1.5.0] - 2026-12-27',
      '## [1.4.1] - 2026-12-27',
    ]);
    assert.match(changelog, /API tools for agents/);
    assert.doesNotMatch(changelog, /API workflows|Not out yet/);
  });

  test('has an empty changelog when the tag has no CHANGELOG.md', async () => {
    const changes = await readChanges({ run, repoDir, from: 'v1.4.0', to: 'v1.4.1' });
    assert.equal(changes.changelog, '');
  });

  test('reports a git problem', async () => {
    const call = readChanges({ run, repoDir: await tempDir(), from: 'v1.4.0', to: 'v1.5.0' });
    await assert.rejects(call, code('git'));
  });
});

describe('createSession', () => {
  const sessionConfig = (aitoolsDir) => ({
    aitoolsDir,
    sessionPath: 'social-media/vscode-aitoolbelt',
  });
  const range = { from: 'v1.4.1', to: 'v1.5.0', now: NOW };

  test('creates a new folder for each session', async () => {
    const aitoolsDir = await tempDir();
    const base = join(aitoolsDir, 'social-media/vscode-aitoolbelt');
    const config = sessionConfig(aitoolsDir);
    assert.equal(await createSession({ config, ...range }), join(base, SESSION));
    assert.equal(await createSession({ config, ...range }), join(base, `${SESSION}-2`));
    assert.equal(await createSession({ config, ...range }), join(base, `${SESSION}-3`));
    assert.deepEqual((await readdir(base)).length, 3);
  });

  test('creates nothing without the .aitools folder', async () => {
    const parent = await tempDir();
    const config = sessionConfig(join(parent, '.aitools'));
    await assert.rejects(createSession({ config, ...range }), code('no-folder'));
    assert.deepEqual(await readdir(parent), []);
  });

  test('uses a given folder', async () => {
    const folder = await tempDir();
    const config = sessionConfig(join(folder, 'missing'));
    assert.equal(await createSession({ config, ...range, folder }), join(folder, SESSION));
  });
});

describe('the command start', () => {
  let config;
  before(async () => {
    config = {
      ...(await loadConfig()),
      repoDir: await createRepo(),
      aitoolsDir: await tempDir(),
      oldestVideoTag: 'v1.5.0',
    };
  });

  async function call(...args) {
    let text = '';
    const write = (chunk) => (text += chunk);
    const exitCode = await main(args, { config, now: () => NOW, write });
    return { exitCode, output: JSON.parse(text) };
  }

  test('prints the range, the changes and the new folder', async () => {
    const { exitCode, output } = await call('start');
    assert.equal(exitCode, 0);
    assert.equal(output.ok, true);
    assert.equal(output.from, 'v1.4.1');
    assert.equal(output.to, 'v1.5.0');
    assert.deepEqual(output.newScenes, ['api-agent']);
    assert.equal(output.videoPossible, true);
    assert.equal(output.folder, join(config.aitoolsDir, config.sessionPath, SESSION));
  });

  test('says that there is no video for an old second tag', async () => {
    const folder = await tempDir();
    const { output } = await call('start', 'v1.4.0', '1.4.1', '--folder', folder);
    assert.equal(output.videoPossible, false);
    assert.equal(dirname(output.folder), folder);
  });

  test('prints an error as JSON, exits with 1 and creates no folder', async () => {
    const folder = await tempDir();
    const { exitCode, output } = await call('start', '1.9.9', '--folder', folder);
    assert.equal(exitCode, 1);
    assert.equal(output.ok, false);
    assert.equal(output.code, 'unknown-tag');
    assert.deepEqual(output.details.tags, TAGS);
    assert.deepEqual(await readdir(folder), []);
  });

  test('rejects an unknown command and an unknown option', async () => {
    assert.equal((await call('stop')).output.code, 'usage');
    assert.equal((await call('start', '--all')).output.code, 'usage');
  });
});
