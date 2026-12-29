// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/posts.mjs';
import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
import {
  checkPost,
  checkTexts,
  countBluesky,
  countLinkedIn,
  countMastodon,
} from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/texts.mjs';

const config = await loadConfig();
const temps = [];
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

const PRODUCT = 'https://hardcodevibes.github.io/es-builder/';
const PROJECT = 'https://hardcodevibes.github.io/';
const TAGS = '#OpenSource #RaspberryPi #RetroGaming #VibeCoding #HardCodeVibes';

const LINKEDIN = [
  'EmuStation Builder shows your uploads before it saves them.',
  '• You see each game and its system first. No games are included, so bring your own games. '.repeat(6),
  `EmuStation Builder: ${PRODUCT}`,
  `It is part of the project HardCodeVibes: ${PROJECT}`,
  TAGS,
].join('\n\n');

const BLUESKY = [
  'Check your uploads before you save them.',
  'hardcodevibes.github.io/es-builder/',
  'Part of HardCodeVibes: hardcodevibes.github.io',
  TAGS,
].join('\n');

const MASTODON = [
  'EmuStation Builder now shows your uploads first. Bring your own games.',
  'I made the video with AI help.',
  PRODUCT,
  `Part of HardCodeVibes: ${PROJECT}`,
  TAGS,
].join('\n');

const GOOD = { linkedin: LINKEDIN, bluesky: BLUESKY, mastodon: MASTODON };

const check = (network, text, hasVideo = true) => checkPost(network, text, { config, hasVideo });
const rules = (network, text, hasVideo) => check(network, text, hasVideo).problems.map((p) => p.rule);
const changed = (network, from, to) => {
  assert.ok(GOOD[network].includes(from), from);
  return GOOD[network].replace(from, () => to);
};

describe('counting', () => {
  test('counts graphemes for Bluesky and UTF-16 units for LinkedIn', () => {
    assert.equal(countBluesky('👩‍💻'), 1);
    assert.equal(countMastodon('👩‍💻', 23), 1);
    assert.equal(countLinkedIn('👩‍💻'), 5);
  });

  test('counts each address as 23 for Mastodon', () => {
    const long = `https://example.com/${'a'.repeat(90)}`;
    assert.equal(countMastodon(`${long} ${long}`, 23), 47);
    assert.equal(countMastodon('See http://x.io.', 23), 4 + 23 + 1);
  });

  test('does not count the line break at the end of a file', () => {
    for (const count of [countLinkedIn, countBluesky, countMastodon]) {
      assert.equal(count('abc\n', 23), 3);
      assert.equal(count('a\r\nb\r\n', 23), 3);
    }
  });
});

describe('checkPost', () => {
  test('accepts a good text for each network', () => {
    for (const [network, text] of Object.entries(GOOD)) {
      assert.deepEqual(check(network, `${text}\n`), { problems: [], warnings: [] }, network);
    }
  });

  test('reports an empty text once', () => {
    assert.deepEqual(rules('bluesky', ' \n'), ['empty']);
  });

  test('reports a text that is too long', () => {
    for (const [network, file, limit, count] of [
      ['linkedin', 'LINKED-IN.md', 3000, countLinkedIn],
      ['bluesky', 'BLUE-SKY.md', 300, countBluesky],
      ['mastodon', 'MASTODON.md', 500, countMastodon],
    ]) {
      const atLimit = `${GOOD[network]} ${'a'.repeat(limit - count(GOOD[network], 23) - 1)}`;
      assert.deepEqual(rules(network, `${atLimit}\n`), [], network);
      const [problem] = check(network, `${atLimit}a`).problems;
      assert.deepEqual([problem.file, problem.rule, problem.value], [file, 'length', limit + 1]);
    }
  });

  test('reports a missing address of the product', () => {
    for (const network of Object.keys(GOOD)) {
      const text = GOOD[network].replace(/(https:\/\/)?hardcodevibes\.github\.io\/es-builder\//, '');
      assert.deepEqual(rules(network, text), ['product-link'], network);
    }
  });

  test('reports a missing address of the project, also next to the address of the product', () => {
    assert.deepEqual(rules('mastodon', changed('mastodon', `: ${PROJECT}`, '')), ['project-link']);
    assert.deepEqual(rules('linkedin', changed('linkedin', `HardCodeVibes: ${PROJECT}`, 'HardCodeVibes')), ['project-link']);
    assert.deepEqual(rules('bluesky', changed('bluesky', ': hardcodevibes.github.io', '')), ['project-link']);
  });

  test('does not take a deeper path for the address of the product', () => {
    for (const network of Object.keys(GOOD)) {
      const address = network === 'bluesky' ? PRODUCT.slice('https://'.length) : PRODUCT;
      const deeper = changed(network, address, `${address}extra/page`);
      assert.deepEqual(rules(network, deeper), ['product-link'], network);
      for (const end of [address.slice(0, -1), `${address}.`, `(${address.slice(0, -1)})`, `(${address})`]) {
        assert.deepEqual(rules(network, changed(network, address, end)), [], end);
      }
    }
  });

  test('lets only Bluesky leave out https://', () => {
    const bare = changed('mastodon', `: ${PROJECT}`, ': hardcodevibes.github.io');
    assert.deepEqual(rules('mastodon', bare), ['project-link']);
    const short = changed('mastodon', PRODUCT, PRODUCT.slice('https://'.length));
    assert.deepEqual(rules('mastodon', short), ['product-link']);
  });

  test('reports a missing project name, hashtags and addresses do not count', () => {
    const text = changed('bluesky', 'Part of HardCodeVibes', 'Part of it');
    assert.deepEqual(rules('bluesky', text), ['project-name']);
  });

  test('reports a missing hashtag', () => {
    for (const network of Object.keys(GOOD)) {
      const [problem, ...rest] = check(network, changed(network, ' #VibeCoding', '')).problems;
      assert.deepEqual([problem.rule, problem.value, rest], ['hashtags', '#VibeCoding', []]);
    }
  });

  test('allows more hashtags, but not for Mastodon', () => {
    const [problem] = check('mastodon', `${MASTODON} #API`).problems;
    assert.deepEqual([problem.rule, problem.value], ['hashtags', '#API']);
    assert.deepEqual(rules('linkedin', `${LINKEDIN} #API`), []);
    assert.deepEqual(rules('mastodon', `${MASTODON}\nOur #1 wish: ${PROJECT}#top`), []);
  });

  test('reports Markdown marks', () => {
    for (const mark of ['**new**', '__new__', '`code`', '[docs](x)', '\n## New\n']) {
      assert.deepEqual(rules('linkedin', `${LINKEDIN}\n${mark}`), ['markdown'], mark);
    }
  });

  test('takes a hashtag or a list at the start of a line as plain text', () => {
    assert.deepEqual(rules('linkedin', `${LINKEDIN}\n#OpenSource\n- one point`), []);
  });

  test('reports placeholder text', () => {
    for (const text of ['TODO', 'TBD', '{{name}}', '<link>']) {
      assert.deepEqual(rules('linkedin', `${LINKEDIN}\n${text}`), ['placeholder'], text);
    }
  });

  test('wants an AI note for Mastodon when there is a video', () => {
    const text = changed('mastodon', 'I made the video with AI help.', 'The video shows EmuStation Builder.');
    assert.deepEqual(rules('mastodon', text), ['ai-note']);
    assert.deepEqual(rules('mastodon', text, false), []);
    assert.deepEqual(rules('mastodon', MASTODON, false), ['ai-note']);
  });

  test('takes only a sentence about the making of the video as the AI note', () => {
    const note = 'I made the video with AI help.';
    const other = changed('mastodon', note, 'The video shows a page that AI wrote.');
    assert.deepEqual(rules('mastodon', other), ['ai-note']);
    for (const good of [note, 'The video was created with the help of AI.']) {
      assert.deepEqual(rules('mastodon', changed('mastodon', note, good)), [], good);
    }
  });

  test('warns about the length and the first paragraph of LinkedIn', () => {
    const short = ['No games included.', PRODUCT, `HardCodeVibes ${PROJECT}`, TAGS].join('\n\n');
    assert.deepEqual(check('linkedin', short).warnings.map((w) => w.rule), ['length-aim']);
    const long = `${'a'.repeat(141)}\n\n${LINKEDIN}`;
    const { problems, warnings } = check('linkedin', long);
    assert.deepEqual(problems, []);
    assert.deepEqual(warnings.map((w) => [w.rule, w.value]), [['first-paragraph', 141]]);
  });
});

describe('the note about games', () => {
  const post = (text) => [text, PRODUCT, `HardCodeVibes: ${PROJECT}`, TAGS].join('\n\n');
  const noGames = (network, text) =>
    check(network, post(text), false).warnings.some(({ rule }) => rule === 'no-games');

  test('warns when a post does not say that games are not included', () => {
    for (const network of ['linkedin', 'mastodon']) {
      assert.equal(noGames(network, 'A new page for controllers.'), true);
      assert.equal(noGames(network, 'There are no games in the image.'), false);
      assert.equal(noGames(network, 'Bring your own games.'), false);
      assert.equal(noGames(network, 'No games included.'), false);
    }
  });

  test('does not warn for Bluesky, which has little room', () => {
    assert.equal(noGames('bluesky', 'A new page for controllers.'), false);
  });
});

async function session(files) {
  const folder = await mkdtemp(join(tmpdir(), 'posts-texts-'));
  temps.push(folder);
  for (const [name, content] of Object.entries(files)) await writeFile(join(folder, name), content);
  return folder;
}

const POSTS = { 'LINKED-IN.md': LINKEDIN, 'BLUE-SKY.md': BLUESKY, 'MASTODON.md': MASTODON };
const found = ({ problems }) => problems.map((p) => [p.file, p.rule]);

describe('checkTexts', () => {
  test('accepts the files of a session with a video', async () => {
    const folder = await session({ ...POSTS, 'ALT-TEXT.md': 'A film.\n', 'storyboard.json': '{}' });
    assert.deepEqual(await checkTexts(folder, { config }), { problems: [], warnings: [] });
  });

  test('wants an alt text when there is a storyboard', async () => {
    for (const [extra, rule] of [[{}, 'missing-file'], [{ 'ALT-TEXT.md': '\n' }, 'empty']]) {
      const folder = await session({ ...POSTS, 'storyboard.json': '{}', ...extra });
      assert.deepEqual(found(await checkTexts(folder, { config })), [['ALT-TEXT.md', rule]]);
    }
  });

  test('wants an alt text that Mastodon takes', async () => {
    const files = { ...POSTS, 'storyboard.json': '{}' };
    const good = await session({ ...files, 'ALT-TEXT.md': `${'x'.repeat(1500)}\n` });
    assert.deepEqual((await checkTexts(good, { config })).problems, []);
    const long = await session({ ...files, 'ALT-TEXT.md': 'x'.repeat(1501) });
    const { problems } = await checkTexts(long, { config });
    assert.deepEqual(found({ problems }), [['ALT-TEXT.md', 'length']]);
    assert.equal(problems[0].value, 1501);
  });

  test('names missing posts and wants no AI note without a storyboard', async () => {
    const folder = await session({ 'MASTODON.md': MASTODON });
    assert.deepEqual(found(await checkTexts(folder, { config })), [
      ['LINKED-IN.md', 'missing-file'],
      ['BLUE-SKY.md', 'missing-file'],
      ['MASTODON.md', 'ai-note'],
    ]);
  });
});

describe('a release without news', () => {
  const noNews = async (files) => found(await checkTexts(await session(files), { config, noNews: true }));

  test('needs only facts.md', async () => {
    assert.deepEqual(await noNews({ 'facts.md': 'Nothing new.' }), []);
    assert.deepEqual(await noNews({}), [['facts.md', 'missing-file']]);
    assert.deepEqual(await noNews({ 'facts.md': '\n' }), [['facts.md', 'empty']]);
  });

  test('has no posts and no video', async () => {
    for (const name of ['MASTODON.md', 'ALT-TEXT.md', 'storyboard.json', '20261229143005_es-builder.mp4']) {
      assert.deepEqual(await noNews({ 'facts.md': 'x', [name]: 'x' }), [[name, 'not-expected']]);
    }
  });

  test('forgotten posts are a problem without the option', async () => {
    const folder = await session({ 'facts.md': 'x' });
    const { problems } = await checkTexts(folder, { config });
    assert.deepEqual(problems.map(({ rule }) => rule), Array(3).fill('missing-file'));
  });
});

describe('the command check', () => {
  async function call(...args) {
    let text = '';
    const write = (chunk) => (text += chunk);
    const exitCode = await main(['check', ...args], { config, write });
    return { exitCode, output: JSON.parse(text) };
  }

  test('lists the problems and exits with 0', async () => {
    const { exitCode, output } = await call(await session({}));
    assert.equal(exitCode, 0);
    assert.equal(output.ok, true);
    assert.equal(output.problems.length, 3);
    assert.deepEqual(output.warnings, []);
  });

  test('has the option for a release without news', async () => {
    const folder = await session({ 'facts.md': 'Nothing new.' });
    const { output } = await call(folder, '--no-news');
    assert.deepEqual(output, { ok: true, problems: [], warnings: [] });
  });

  test('stops for a missing folder and a wrong call', async () => {
    const folder = await session({ file: '' });
    for (const path of [join(folder, 'missing'), join(folder, 'file')]) {
      const { exitCode, output } = await call(path);
      assert.deepEqual([exitCode, output.code], [1, 'no-folder'], path);
    }
    assert.equal((await call()).output.code, 'usage');
    assert.equal((await call(folder, folder)).output.code, 'usage');
  });
});
