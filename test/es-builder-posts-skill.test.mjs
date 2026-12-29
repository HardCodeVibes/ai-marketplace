// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/posts.mjs';
import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
import {
  checkStoryboard,
  PICTURES,
} from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/storyboard.mjs';
import { checkPost } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/texts.mjs';

const root = new URL('../', import.meta.url);
const skillDir = new URL('plugins/asocialmedia-tools/skills/write-es-builder-posts/', root);
// Empty if the file does not exist, so each test fails on its own.
const read = (path, base = skillDir) => readFile(new URL(path, base), 'utf8').catch(() => '');

const REFERENCES = ['posts.md', 'storyboard.md', 'recordings.md'];
const skill = await read('SKILL.md');
const [posts, storyboardText, recordings] = await Promise.all(
  REFERENCES.map((name) => read('references/' + name)),
);
const storyboardSource = await read('scripts/lib/storyboard.mjs');

const SCRIPT = 'node "$' + '{CLAUDE_SKILL_DIR}/scripts/posts.mjs"';
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
const section = (text, heading) => {
  const [, rest = ''] = text.split(heading + '\n');
  return rest.split(/^#{1,3} /m)[0].trim();
};

// The frontmatter has only simple "key: value" lines.
const [, head = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill) ?? [];
const frontmatter = new Map(
  head.split('\n').map((line) => {
    const [, key, value] = /^([a-z-]+): (.*)$/.exec(line) ?? [];
    return [key, value?.replace(/^'(.*)'$/, '$1')];
  }),
);

test('the frontmatter has the needed values', () => {
  assert.equal(frontmatter.get('name'), 'write-es-builder-posts');
  const description = frontmatter.get('description') ?? '';
  assert.ok(description.length > 0 && description.length < 1024);
  assert.match(description, /only when the user calls it/);
  assert.equal(frontmatter.get('disable-model-invocation'), 'true');
  assert.equal(frontmatter.get('argument-hint'), '[from version] [to version]');
  assert.equal(frontmatter.get('allowed-tools'), 'Bash(' + SCRIPT + ' *)');
});

test('SKILL.md has under 500 lines and links the references', () => {
  assert.ok(body.length > 0);
  assert.ok(skill.trimEnd().split('\n').length < 500);
  for (const name of REFERENCES) assert.ok(body.includes('(references/' + name + ')'), name);
});

test('SKILL.md uses the skill humanizer for the posts, the texts of the video and the alt text', () => {
  assert.equal(section(body, '### 4. Write the posts').split('`humanizer`').length - 1, 1);
  assert.equal(section(body, '### 7. Make the video').split('`humanizer`').length - 1, 2);
});

test('every command block uses a real command with valid arguments, and no command is missing', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'es-posts-skill-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const config = { ...(await loadConfig()), cacheDir: folder, demosDir: folder };
  const call = async (args) => {
    let output = '';
    await main(args, {
      config,
      run: async () => {
        throw new Error('no programs in tests');
      },
      write: (chunk) => (output += chunk),
    });
    return JSON.parse(output);
  };
  const names = /commands: (.*)\.$/.exec((await call([])).message)[1].split(', ');
  const values = { FROM: 'webui-v1.0.0', TO: 'webui-v1.1.0', SCENE: 'upload', FOLDER: folder, PARENT: folder };

  const used = new Set();
  for (const line of body.split('\n').map((text) => text.trim())) {
    if (!line.startsWith(SCRIPT)) continue;
    const args = line
      .slice(SCRIPT.length)
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/^'(.*)'$/, '$1'))
      .map((word) => values[word] ?? word);
    // Without programs and tools, a valid call ends with some other error.
    const { code, message } = await call(args);
    assert.notEqual(code, 'usage', line + ': ' + message);
    used.add(args[0]);
  }
  assert.deepEqual([...used].sort(), names.sort());
});

test('every error code of the scripts has a row in the table of errors', async () => {
  const files = (await readdir(new URL('scripts/', skillDir), { recursive: true })).filter((name) =>
    name.endsWith('.mjs'),
  );
  const sources = await Promise.all(files.map((name) => read('scripts/' + name)));
  const codes = new Set(
    [...sources.join('\n').matchAll(/(?:PostsError\(\s*|\bcode: )'([a-z-]+)'/g)].map(([, code]) => code),
  );
  assert.ok(codes.size > 20);
  const rows = [...section(body, '## Errors').matchAll(/^\| ([^|]*) \|/gm)].map(([, cell]) => cell);
  const described = new Set(rows.flatMap((cell) => [...cell.matchAll(/\x60([a-z-]+)\x60/g)].map(([, code]) => code)));
  assert.deepEqual([...described].sort(), [...codes].sort());
});

test('storyboard.md has all colors, all pictures and the limits of the script', () => {
  const [, colors] = /const COLORS = \{([\s\S]*?)\n\};/.exec(storyboardSource);
  const names = [...colors.matchAll(/^ {2}(\w+): \{/gm)].map(([, name]) => name);
  assert.equal(names.length, 7);
  for (const name of [...names, ...PICTURES]) {
    assert.ok(storyboardText.includes('\x60' + name + '\x60'), name);
  }
  const [, limits] = /const LIMITS = \{(.*?)\};/.exec(storyboardSource);
  const rows = section(storyboardText, '## Limits of the texts');
  for (const [, name, limit] of limits.matchAll(/(\w+): (\d+)/g)) {
    assert.match(rows, new RegExp('^\\| \x60' + name + '\x60[^|]* \\| ' + limit + ' \\|', 'm'), name);
  }
});

test('posts.md has a good example for a range with only fixes, without a video', async () => {
  const text = section(posts, '### Mastodon, example for a fix');
  const [, post = ''] = /\x60{3}text\n([\s\S]*?)\n\x60{3}/.exec(text) ?? [];
  const result = checkPost('mastodon', post, { config: await loadConfig(), hasVideo: false });
  assert.deepEqual(result, { problems: [], warnings: [] });
});

test('SKILL.md has the seven hard rules', () => {
  assert.equal([...section(body, '## Hard rules').matchAll(/^\d\. \*\*/gm)].length, 7);
});

test('the example in storyboard.md has no problems', async () => {
  const config = await loadConfig();
  const [, json = 'null'] = /\x60{3}json\n([\s\S]*?)\n\x60{3}/.exec(section(storyboardText, '## Example')) ?? [];
  const recording = (id, end, width, height, info) => {
    const { works, replayed, isGame = false } = info;
    return [id, { window: { width, height }, end, frames: [], isGame, works, replayed }];
  };
  // The length of these recordings of webui-v1.1.0. An agent wrote the scenes ready and bulk.
  const recordings = new Map([
    recording('tv', 28500, 1280, 720, config.scenes.tv),
    recording('ready', 6434, 1088, 680, { works: [], replayed: [] }),
    recording('bulk', 14067, 1088, 680, { works: ['thwaite'], replayed: [] }),
  ]);
  assert.deepEqual(checkStoryboard(JSON.parse(json), recordings, config), []);
});

test('posts.md has a good example for each network', async () => {
  const config = await loadConfig();
  for (const [title, network] of [
    ['LinkedIn', 'linkedin'],
    ['Bluesky', 'bluesky'],
    ['Mastodon', 'mastodon'],
  ]) {
    const [, post = ''] = /\x60{3}text\n([\s\S]*?)\n\x60{3}/.exec(section(posts, '### ' + title + ', example')) ?? [];
    assert.deepEqual(checkPost(network, post, { config, hasVideo: true }), { problems: [], warnings: [] }, title);
  }
});

test('recordings.md names every scene, every work and the line for the credits', async () => {
  const config = await loadConfig();
  for (const name of [...Object.keys(config.scenes), ...config.blockedScenes, ...Object.keys(config.works)]) {
    assert.ok(recordings.includes('\x60' + name + '\x60'), name);
  }
  assert.ok(recordings.includes('// credits: {"works": ["thwaite"], "replayed": []}'));
});

test('no file of the skill names another product', async () => {
  const names = await readdir(skillDir, { recursive: true, withFileTypes: true });
  const files = names.filter((entry) => entry.isFile() && !entry.name.endsWith('.woff2') && !entry.name.endsWith('.ttf'));
  assert.ok(files.length > 15);
  for (const entry of files) {
    const text = await readFile(join(entry.parentPath, entry.name), 'utf8');
    assert.doesNotMatch(text, /vscode-aitoolbelt|AI ToolBelt|exceljs/i, entry.name);
  }
});
