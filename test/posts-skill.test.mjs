// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/posts.mjs';
import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/base.mjs';
import {
  checkStoryboard,
  PICTURES,
} from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/storyboard.mjs';
import { checkPost } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/texts.mjs';

const root = new URL('../', import.meta.url);
const skillDir = new URL('plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/', root);
// Empty if the file does not exist, so each test fails on its own.
const read = (path, base = skillDir) => readFile(new URL(path, base), 'utf8').catch(() => '');

const REFERENCES = ['posts.md', 'storyboard.md', 'recordings.md'];
const skill = await read('SKILL.md');
const [posts, storyboardText, recordings] = await Promise.all(
  REFERENCES.map((name) => read('references/' + name)),
);
const spec = await read('docs/superpowers/specs/2026-12-28-write-aitoolbelt-posts-design.md', root);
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
  assert.equal(frontmatter.get('name'), 'write-aitoolbelt-posts');
  const description = frontmatter.get('description') ?? '';
  assert.ok(description.length > 0 && description.length < 1024);
  assert.match(description, /only when the user calls it/);
  assert.equal(frontmatter.get('disable-model-invocation'), 'true');
  assert.equal(frontmatter.get('argument-hint'), '[from version] [to version]');
  assert.equal(frontmatter.get('allowed-tools'), 'Bash(' + SCRIPT + ' *)');
});

test('SKILL.md has under 300 lines and links the references', () => {
  assert.ok(body.length > 0);
  assert.ok(skill.trimEnd().split('\n').length < 300);
  for (const name of REFERENCES) assert.ok(body.includes('(references/' + name + ')'), name);
});

test('SKILL.md uses the skill humanizer for the posts, the texts of the video and the alt text', () => {
  assert.equal(section(body, '### 4. Write the posts').split('`humanizer`').length - 1, 1);
  assert.equal(section(body, '### 7. Make the video').split('`humanizer`').length - 1, 2);
});

test('every command block uses a real command with valid arguments, and no command is missing', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'posts-skill-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const config = { ...(await loadConfig()), cacheDir: folder, demosDir: folder };
  const call = async (args) => {
    let output = '';
    await main(args, {
      config,
      // Valid arguments come as far as the first program.
      run: async () => {
        throw new Error('no programs in tests');
      },
      write: (chunk) => (output += chunk),
    });
    return JSON.parse(output);
  };
  const names = /commands: (.*)\.$/.exec((await call([])).message)[1].split(', ');
  const values = { FROM: 'v1.4.1', TO: 'v1.5.0', SCENE: 'boards', FOLDER: folder, PARENT: folder };

  const used = new Set();
  for (const line of body.split('\n').map((text) => text.trim())) {
    if (!line.startsWith(SCRIPT)) continue;
    const args = line
      .slice(SCRIPT.length)
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/^'(.*)'$/, '$1'))
      .map((word) => values[word] ?? word);
    const { ok, code, message } = await call(args);
    assert.ok(ok || code === 'internal', line + ': ' + message);
    if (!ok) assert.match(message, /no programs in tests/, line);
    used.add(args[0]);
  }
  assert.deepEqual([...used].sort(), names.sort());
});

test('the hard rules are word for word from the spec, in its order', () => {
  const rules = section(spec, '## Hard rules');
  assert.equal([...rules.matchAll(/^\d\. \*\*/gm)].length, 7);
  assert.ok(oneLine(section(body, '## Hard rules')).startsWith(oneLine(rules)));
});

test('the rules to choose changes are word for word from the spec', () => {
  const rules = section(spec, '### How to choose changes');
  assert.ok(rules.length > 0);
  assert.ok(oneLine(section(body, '## How to choose changes')).startsWith(oneLine(rules)));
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

test('the example in storyboard.md has no problems', () => {
  const [, json = 'null'] = /\x60{3}json\n([\s\S]*?)\n\x60{3}/.exec(section(storyboardText, '## Example')) ?? [];
  // The recording api-agent of v1.5.0 has this length and this cut.
  const recording = {
    window: { width: 960, height: 540 },
    end: 33948,
    cuts: [{ from: 19060, to: 24929 }],
    frames: [],
    events: [],
  };
  assert.deepEqual(checkStoryboard(JSON.parse(json), new Map([['api-agent', recording]])), []);
});

test('storyboard.md has all colors, all pictures and the limits of the script', () => {
  const [, colors] = /const COLORS = \{([\s\S]*?)\n\};/.exec(storyboardSource);
  const names = [...colors.matchAll(/^ {2}(\w+): \{/gm)].map(([, name]) => name);
  assert.equal(names.length, 6);
  for (const name of [...names, ...PICTURES]) {
    assert.ok(storyboardText.includes('\x60' + name + '\x60'), name);
  }
  const [, limits] = /const LIMITS = \{(.*?)\};/.exec(storyboardSource);
  const rows = section(storyboardText, '## Limits of the texts');
  for (const [, name, limit] of limits.matchAll(/(\w+): (\d+)/g)) {
    assert.match(rows, new RegExp('^\\| \x60' + name + '\x60[^|]* \\| ' + limit + ' \\|', 'm'), name);
  }
});

test('posts.md has two good examples for each network', async () => {
  const config = await loadConfig();
  for (const [title, network] of [
    ['LinkedIn', 'linkedin'],
    ['Bluesky', 'bluesky'],
    ['Mastodon', 'mastodon'],
  ]) {
    for (const number of [1, 2]) {
      const text = section(posts, '### ' + title + ', example ' + number);
      const [, post = ''] = /\x60{3}text\n([\s\S]*?)\n\x60{3}/.exec(text) ?? [];
      const result = checkPost(network, post, { config, hasVideo: true });
      assert.deepEqual(result, { problems: [], warnings: [] }, title + ' ' + number);
    }
  }
});

test('posts.md has a good example for a range with only fixes, without a video', async () => {
  const text = section(posts, '### Mastodon, example for a fix');
  const [, post = ''] = /\x60{3}text\n([\s\S]*?)\n\x60{3}/.exec(text) ?? [];
  const result = checkPost('mastodon', post, { config: await loadConfig(), hasVideo: false });
  assert.deepEqual(result, { problems: [], warnings: [] });
});

test('recordings.md names the functions of a scene that exist in the recorder', async () => {
  const stage = await read('test/fixtures/recorder/stage.ts.txt', root);
  const names = ['click', 'drag', 'moveTo', 'type', 'press', 'command', 'webview', 'hold', 'cut'];
  for (const name of names) {
    assert.match(stage, new RegExp('^  async ' + name + '[(<]', 'm'), name);
    assert.match(recordings, new RegExp('\x60stage\\.' + name + '\\('), name);
  }
});
