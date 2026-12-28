// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/posts.mjs';
import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/base.mjs';
import { readShownCode } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/demo.mjs';
import { buildPicture } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/picture.mjs';
import { checkPost } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/texts.mjs';

const root = new URL('../', import.meta.url);
const skillDir = new URL('plugins/asocialmedia-tools/skills/write-exceljs-posts/', root);
// Empty if the file does not exist, so each test fails on its own.
const read = (path, base = skillDir) => readFile(new URL(path, base), 'utf8').catch(() => '');

const REFERENCES = ['posts.md', 'demo.md'];
const skill = await read('SKILL.md');
const [posts, demo] = await Promise.all(REFERENCES.map((name) => read(`references/${name}`)));
const specs = 'docs/superpowers/specs/2026-12-28-write-';
const spec = await read(`${specs}exceljs-posts-design.md`, root);
const oldSpec = await read(`${specs}aitoolbelt-posts-design.md`, root);

const SCRIPT = 'node "$' + '{CLAUDE_SKILL_DIR}/scripts/posts.mjs"';
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
const section = (text, heading) => {
  const [, rest = ''] = text.split(`${heading}\n`);
  return rest.split(/^#{1,3} /m)[0].trim();
};
const block = (text, language) =>
  new RegExp('\x60{3}' + language + '\n([\\s\\S]*?)\n\x60{3}').exec(text)?.[1] ?? '';

// The frontmatter has only simple "key: value" lines.
const [, head = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill) ?? [];
const frontmatter = new Map(
  head.split('\n').map((line) => {
    const [, key, value] = /^([a-z-]+): (.*)$/.exec(line) ?? [];
    return [key, value?.replace(/^'(.*)'$/, '$1')];
  }),
);

test('the frontmatter has the needed values', () => {
  assert.equal(frontmatter.get('name'), 'write-exceljs-posts');
  const description = frontmatter.get('description') ?? '';
  assert.ok(description.length > 0 && description.length < 1024);
  assert.match(description, /only when the user calls it/);
  assert.equal(frontmatter.get('disable-model-invocation'), 'true');
  assert.equal(frontmatter.get('argument-hint'), '[from version] [to version]');
  assert.equal(frontmatter.get('allowed-tools'), `Bash(${SCRIPT} *)`);
});

test('SKILL.md has under 300 lines and links the references', () => {
  assert.ok(body.length > 0);
  assert.ok(skill.trimEnd().split('\n').length < 300);
  for (const name of REFERENCES) assert.ok(body.includes(`(references/${name})`), name);
});

test('every command block uses a real command, and no command is missing', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'exceljs-posts-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const config = { ...(await loadConfig()), cacheDir: folder, demosDir: folder, browsersDir: folder };
  const call = async (args) => {
    let output = '';
    await main(args, {
      config,
      run: async () => {
        throw new Error('no programs in tests');
      },
      fetch: async () => {
        throw new Error('no network in tests');
      },
      write: (chunk) => (output += chunk),
    });
    return JSON.parse(output);
  };
  const names = /commands: (.*)\.$/.exec((await call([])).message)[1].split(', ');
  const values = { FROM: 'v5.0.1', TO: 'v5.0.2', FOLDER: folder, PARENT: folder };

  const used = new Set();
  for (const line of body.split('\n').map((text) => text.trim())) {
    if (!line.startsWith(SCRIPT)) continue;
    const args = line
      .slice(SCRIPT.length)
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/^'(.*)'$/, '$1'))
      .map((word) => values[word] ?? word);
    const { code, message } = await call(args);
    assert.notEqual(code, 'usage', `${line}: ${message}`);
    used.add(args[0]);
  }
  assert.deepEqual([...used].sort(), names.sort());
});

test('the hard rules are word for word those of the old skill', () => {
  const rules = section(oldSpec, '## Hard rules');
  assert.equal([...rules.matchAll(/^\d\. \*\*/gm)].length, 7);
  assert.ok(oneLine(section(body, '## Hard rules')).startsWith(oneLine(rules)));
});

test('the rules to choose the main change are word for word from the spec', () => {
  const rules = section(spec, '### How to choose the main change');
  assert.ok(rules.length > 0);
  assert.ok(oneLine(section(body, '## How to choose the main change')).startsWith(oneLine(rules)));
});

test('every error code of the scripts has a row in the table of errors', async () => {
  const files = (await readdir(new URL('scripts/', skillDir), { recursive: true })).filter((name) =>
    name.endsWith('.mjs'),
  );
  const sources = await Promise.all(files.map((name) => read(`scripts/${name}`)));
  const codes = new Set(
    [...sources.join('\n').matchAll(/(?:PostsError\(\s*|\bcode: )'([a-z-]+)'/g)].map(([, code]) => code),
  );
  assert.ok(codes.size > 20);
  const rows = [...section(body, '## Errors').matchAll(/^\| ([^|]*) \|/gm)].map(([, cell]) => cell);
  const described = rows.flatMap((cell) => [...cell.matchAll(/\x60([a-z-]+)\x60/g)].map(([, code]) => code));
  assert.deepEqual([...new Set(described)].sort(), [...codes].sort());
});

test('posts.md has a good example for each network, and one without a picture', async () => {
  const config = await loadConfig();
  const check = (heading, network, hasPicture) => {
    const post = block(section(posts, heading), 'text');
    assert.deepEqual(checkPost(network, post, { config, hasPicture }), { problems: [], warnings: [] }, heading);
  };
  check('### LinkedIn', 'linkedin', true);
  check('### Bluesky', 'bluesky', true);
  check('### Mastodon', 'mastodon', true);
  check('### Mastodon, without a picture', 'mastodon', false);
});

test('the example in demo.md fits into a picture', async () => {
  const example = section(demo, '## Example');
  const code = readShownCode(block(example, 'js'));
  const part = (text) => ({ package: 'exceljs', version: '4.4.0', kind: 'output', text });
  const result = { code, before: part('partA1'), after: part('part_x0041_1') };
  assert.deepEqual(buildPicture(JSON.parse(block(example, 'json') || 'null'), result, await loadConfig()).problems, []);
});

test('README.md and CLAUDE.md name the skill', async () => {
  for (const name of ['README.md', 'CLAUDE.md']) assert.match(await read(name, root), /write-exceljs-posts/, name);
});
