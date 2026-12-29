// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/base.mjs';
import { checkPost, checkTexts, countMastodon } from '../plugins/asocialmedia-tools/skills/write-exceljs-posts/scripts/lib/texts.mjs';

const config = await loadConfig();
const temps = [];
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

const PRODUCT = 'https://github.com/HardCodeVibes/exceljs';
const PROJECT = 'https://hardcodevibes.github.io/';
const TAGS = '#OpenSource #NodeJS #Excel #VibeCoding #HardCodeVibes';
const NOTE = 'I made the picture with AI help.';

const LINKEDIN = [
  'A part number such as part_x0041_1 can change when exceljs saves and loads your file.',
  'You get partA1, and there is no error. Our maintained fork of exceljs keeps the text as it is. '.repeat(6),
  'With an npm alias, your imports stay the same:\nnpm install exceljs@npm:@hardcodevibes/exceljs',
  `${PRODUCT}\nThe fork is not affiliated with the original project.`,
  `It is part of the project HardCodeVibes: ${PROJECT}`,
  TAGS,
].join('\n\n');

const BLUESKY = `Save part_x0041_1 with exceljs, load it, and you get partA1. There is no error. Our maintained fork keeps it. With an npm alias, your imports stay.

github.com/HardCodeVibes/exceljs
Part of HardCodeVibes: hardcodevibes.github.io/

${TAGS}`;

const MASTODON = [
  'Save the text part_x0041_1 with exceljs, load it again, and you get partA1. Our maintained fork keeps your text.',
  'With an npm alias, your imports stay the same.',
  `MIT license: ${PRODUCT}`,
  `Part of HardCodeVibes: ${PROJECT}`,
  NOTE,
  TAGS,
].join('\n');

const GOOD = { linkedin: LINKEDIN, bluesky: BLUESKY, mastodon: MASTODON };
const check = (network, text, hasPicture = true) => checkPost(network, text, { config, hasPicture });
const rules = (network, text, hasPicture) => check(network, text, hasPicture).problems.map(({ rule }) => rule);
const changed = (network, from, to) => {
  assert.ok(GOOD[network].includes(from), from);
  return GOOD[network].replaceAll(from, () => to);
};

describe('checkPost', () => {
  test('accepts a good text for each network', () => {
    for (const [network, text] of Object.entries(GOOD)) {
      assert.deepEqual(check(network, `${text}\n`), { problems: [], warnings: [] }, network);
    }
  });

  test('wants the word fork in the text, not only in an address', () => {
    assert.deepEqual(rules('bluesky', changed('bluesky', 'maintained fork', 'version')), ['fork-word']);
    const text = changed('mastodon', 'maintained fork', 'version') + '\nhttps://example.com/fork';
    assert.deepEqual(rules('mastodon', text), ['fork-word']);
  });

  test('refuses words about security', () => {
    for (const word of ['secure', 'insecure', 'unsafe', 'exploit', 'Security', 'safe', 'safer', 'safely', 'vulnerable', 'vulnerability', 'vulnerabilities', 'cve-2026-12345']) {
      assert.deepEqual(rules('bluesky', changed('bluesky', 'no error', `no ${word}`)), ['security-word'], word);
    }
  });

  test('LinkedIn names the command and says that the fork is not affiliated', () => {
    assert.deepEqual(rules('linkedin', changed('linkedin', 'exceljs@npm:@hardcodevibes/exceljs', '@hardcodevibes/exceljs')), ['npm-command']);
    assert.deepEqual(rules('linkedin', changed('linkedin', 'not affiliated', 'separate')), ['affiliation']);
  });

  test('each post names the npm alias', () => {
    for (const network of Object.keys(GOOD)) {
      assert.deepEqual(rules(network, changed(network, 'an npm alias', 'npm')), ['alias'], network);
    }
  });

  test('Mastodon has no text that looks like an account', () => {
    assert.deepEqual(rules('mastodon', changed('mastodon', 'MIT license', '@hardcodevibes/exceljs')), ['mention']);
    const link = 'https://www.npmjs.com/package/@hardcodevibes/exceljs';
    assert.deepEqual(rules('mastodon', `${MASTODON}\n${link}`), []);
  });

  test('the note about AI belongs to a picture', () => {
    assert.deepEqual(rules('mastodon', changed('mastodon', NOTE, '')), ['ai-note']);
    assert.deepEqual(rules('mastodon', changed('mastodon', 'the picture', 'an image')), []);
    assert.deepEqual(rules('mastodon', MASTODON, false), ['ai-note']);
    assert.deepEqual(rules('mastodon', changed('mastodon', NOTE, ''), false), []);
  });

  test('finds a missing address, also when only the shorter one is missing', () => {
    assert.deepEqual(rules('mastodon', changed('mastodon', PROJECT, '')), ['project-link']);
    assert.deepEqual(rules('mastodon', changed('mastodon', PRODUCT, `${PRODUCT}-old`)), ['product-link']);
  });

  test('counts the characters of each network', () => {
    const length = BLUESKY.length;
    assert.deepEqual(rules('bluesky', BLUESKY + 'a'.repeat(300 - length)).includes('length'), false);
    assert.ok(rules('bluesky', `${BLUESKY} ${'a'.repeat(300 - length)}`).includes('length'));
    assert.equal(countMastodon(`${PRODUCT} ${PROJECT}`, 23), 47);
  });

  test('finds wrong hashtags, marks and placeholders', () => {
    assert.deepEqual(rules('bluesky', changed('bluesky', '#Excel ', '')), ['hashtags']);
    assert.deepEqual(rules('mastodon', `${MASTODON} #npm`), ['hashtags']);
    assert.deepEqual(rules('linkedin', changed('linkedin', 'partA1', '`partA1`')), ['markdown']);
    assert.deepEqual(rules('bluesky', changed('bluesky', 'partA1', 'TODO')), ['placeholder']);
  });
});

describe('checkTexts', () => {
  async function session(files) {
    const dir = await mkdtemp(join(tmpdir(), 'exceljs-posts-'));
    temps.push(dir);
    for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
    return (await checkTexts(dir, { config })).problems.map(({ file, rule }) => `${file} ${rule}`);
  }
  const altText = (length) => `npm install exceljs@npm:@hardcodevibes/exceljs `.padEnd(length, 'a');
  const posts = { 'LINKED-IN.md': LINKEDIN, 'BLUE-SKY.md': BLUESKY, 'MASTODON.md': MASTODON };

  test('needs an alt text only with a picture', async () => {
    const withPicture = { ...posts, 'picture.json': '{}' };
    assert.deepEqual(await session(withPicture), ['ALT-TEXT.md missing-file']);
    assert.deepEqual(await session({ ...withPicture, 'ALT-TEXT.md': altText(1500) }), []);
    assert.deepEqual(await session({ ...withPicture, 'ALT-TEXT.md': altText(1501) }), ['ALT-TEXT.md length']);
    assert.deepEqual(await session({ ...withPicture, 'ALT-TEXT.md': 'Two dates' }), ['ALT-TEXT.md npm-command']);
    const without = { ...posts, 'MASTODON.md': MASTODON.replace(NOTE, '') };
    assert.deepEqual(await session(without), []);
  });

  test('names each missing post', async () => {
    assert.deepEqual(await session({}), ['LINKED-IN.md missing-file', 'BLUE-SKY.md missing-file', 'MASTODON.md missing-file']);
  });
});
