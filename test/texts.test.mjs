// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { FlowError } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/http.mjs';
import {
  checkText,
  issueLink,
  mentions,
  prLink,
  renderComment,
  renderIssue,
} from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/texts.mjs';

const skill = new URL('../plugins/exceljs-tools/skills/exceljs-bug-review/', import.meta.url);
const read = (path) => readFile(new URL(path, skill), 'utf8');
const config = JSON.parse(await read('config.json'));
const issueTemplate = await read('templates/issue.md');
const commentTemplate = await read('templates/final-comment.md');

const user = (login, type = 'User') => ({ login, type });
const authors = [user('axiac'), user('DOKL57')];
const issue = (values) =>
  renderIssue({
    template: issueTemplate,
    authors,
    agent: 'Claude Code',
    hasPullRequest: true,
    assessment: 'The bug is real.',
    nextVersion: '5.0.4',
    number: 3112,
    ...values,
  });

test('mentions: order stays, no double login, no bot, no deleted account', () => {
  const users = [user('axiac'), null, user('dependabot[bot]', 'Bot'), user('DOKL57'), user('AXIAC')];
  assert.equal(mentions(users), '@axiac @DOKL57');
  assert.equal(mentions([null]), '');
});

test('renderIssue fills every placeholder', () => {
  const text = issue({ assessment: 'First line.\n\nThird line.\r\nFourth line.\n' });
  assert.ok(text.startsWith('@axiac @DOKL57\n\nFYI:'));
  assert.ok(text.includes('I asked Claude Code to check your issue and pull request. This'));
  assert.ok(text.includes('\n\n> First line.\n>\n> Third line.\n> Fourth line.\n\n'));
  assert.ok(text.includes('the new version 5.0.4\n'));
  assert.equal(text.split('\n').at(-1), '<!-- upstream-issue: 3112 -->');
  assert.doesNotMatch(text, /<(AUTHORS|AGENT|issue|SHORT|NEXT|NUMBER)/);
});

test('renderIssue without a pull request', () => {
  const text = issue({ hasPullRequest: false });
  assert.ok(text.includes('to check your issue.'));
  assert.ok(!text.includes('pull request.'));
});

test('renderIssue without authors starts with FYI', () => {
  assert.ok(issue({ authors: [null] }).startsWith('FYI:'));
});

test('renderIssue does not change special characters or placeholders in values', () => {
  const assessment = 'Keep $& and $1 and $$ and <NUMBER> here.';
  assert.ok(issue({ assessment }).includes(`> ${assessment}\n`));
});

test('renderIssue stops when a value is missing', () => {
  for (const values of [{ nextVersion: undefined }, { assessment: ' \n' }, { agent: '' }]) {
    assert.throws(() => issue(values), FlowError);
  }
});

// The tip after the comment. The "@" before the version is needed: npm refuses the alias without it.
const TIP = [
  'P.S.: TIP: Use an alias to avoid refactoring imports:',
  '',
  '\x60\x60\x60json',
  '{',
  '  "dependencies": {',
  '    "exceljs": "npm:@hardcodevibes/exceljs@^5.0.4"',
  '  }',
  '}',
  '\x60\x60\x60',
].join('\n');

test('renderComment equals the comment in issue 11 of the fork, with the tip', () => {
  const expected =
    'The new version with the fix https://github.com/HardCodeVibes/exceljs/pull/13 is released with ' +
    'version 5.0.4: https://www.npmjs.com/package/@hardcodevibes/exceljs\n\n' +
    `Thanks a lot, @axiac @DOKL57 !\n\n${TIP}`;
  for (const value of [authors, '@axiac @DOKL57']) {
    const text = renderComment({ template: commentTemplate, authors: value, forkPr: 13, version: '5.0.4' });
    assert.equal(text, expected);
  }
});

test('renderComment without authors has no thanks line', () => {
  const text = renderComment({ template: commentTemplate, authors: [], forkPr: 13, version: '5.0.4' });
  assert.ok(!text.includes('Thanks'));
  assert.ok(text.endsWith(`package/@hardcodevibes/exceljs\n\n${TIP}`));
});

const title = '[BUG] "a" & $(b) #1 ü 🐛';
const body = 'Line 1\n\n> `code` & more = 100% + 1';

test('issueLink', () => {
  const { url, bodyIncluded } = issueLink({ config, title, body });
  const parsed = new URL(url);
  assert.equal(parsed.origin, 'https://github.com');
  assert.equal(parsed.pathname, '/HardCodeVibes/exceljs/issues/new');
  assert.deepEqual(Object.fromEntries(parsed.searchParams), {
    title,
    body,
    labels: 'bug',
    assignees: 'mkloubert',
  });
  assert.equal(bodyIncluded, true);
});

test('prLink', () => {
  const { url, bodyIncluded } = prLink({ config, branch: 'fix/14-title', title, body });
  const parsed = new URL(url);
  assert.equal(parsed.pathname, '/HardCodeVibes/exceljs/compare/hcv-main...fix/14-title');
  assert.deepEqual(Object.fromEntries(parsed.searchParams), {
    quick_pull: '1',
    title,
    body,
    labels: 'bug',
    assignees: 'mkloubert',
  });
  assert.equal(bodyIncluded, true);
});

test('a link over 7,000 characters has no body', () => {
  const empty = issueLink({ config, title: 't', body: '' }).url.length;
  const fits = issueLink({ config, title: 't', body: 'x'.repeat(7000 - empty) });
  assert.equal(fits.url.length, 7000);
  assert.equal(fits.bodyIncluded, true);
  for (const link of [
    issueLink({ config, title: 't', body: 'x'.repeat(7001 - empty) }),
    prLink({ config, branch: 'fix/1-a', title: 't', body: 'x'.repeat(7000) }),
  ]) {
    assert.equal(link.bodyIncluded, false);
    assert.equal(new URL(link.url).searchParams.has('body'), false);
    assert.equal(new URL(link.url).searchParams.get('title'), 't');
  }
});

const check = (text, allowedMentions = []) => checkText(text, { allowedMentions, config });

test('checkText: closing words are errors', () => {
  const bad = [
    'Fixes #14',
    'closes https://github.com/exceljs/exceljs/issues/3112',
    'Resolves exceljs/exceljs#3112',
    'CLOSE: #1',
    'closed #1',
    'fix #1',
    'Fixed:#1',
    'resolve GH-1',
    'resolved https://github.com/HardCodeVibes/exceljs/issues/13',
    'resolved https://github.com/exceljs/exceljs/pull/13',
    '**Fixes** #14',
    'Fixes [#14](https://example.com)',
    '> This fixes #14.',
    'This will fix\n#14',
  ];
  for (const text of bad) assert.equal(check(text).errors.length, 1, text);
});

test('checkText: references without a closing word are fine', () => {
  const good = [
    'Refs #14',
    'See https://github.com/exceljs/exceljs/issues/3112',
    'This fixes the bug. See #14.',
    'prefix #14',
    'fixes 14 cases',
  ];
  for (const text of good) assert.deepEqual(check(text), { errors: [], warnings: [] }, text);
});

test('checkText: a closing word before a pull request of the fork is only a warning', () => {
  const { errors, warnings } = check('The fix https://github.com/HardCodeVibes/exceljs/pull/13 is out.');
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 1);
});

test('checkText: code, quotes and comments do not hide closing words', () => {
  // A commit message is plain text, so nothing in it is code.
  const bad = [
    '- ```js\n  code\n  ```\n\nFixes #1',
    '# A ` tick\nFixes #1 and `x',
    '<!-- ` -->\nFixes #1\n`x',
    'Use `Fixes #14` here.',
    'Text.\n\n    fixes #1\n',
    '```js\nfixes #1\n```',
    '~~~\nfixes #1\n~~~',
    '> ```\n> fixes #1\n> ```',
    'Two `` fixes #1 `` ticks.',
    '`fixes` #1',
    'fixes `#1`',
  ];
  for (const text of bad) assert.equal(check(text).errors.length, 1, text);
  assert.deepEqual(check('fixes `x` #1').errors, []);
});

test('checkText: a mention in code gives no warning', () => {
  const good = [
    'Use `@types/node`.',
    'Two `` @a ` @b `` ticks.',
    'A span `over\n@a` lines.',
    '```js\n@a\n```',
    '~~~\n@a\n~~~~',
    '> ```\n> @a\n> ```',
    '- ```js\n  code\n  ```',
    '```\n@a',
  ];
  for (const text of good) assert.deepEqual(check(text), { errors: [], warnings: [] }, text);
});

test('checkText: a mention near code gives a warning', () => {
  const bad = [
    'A single ` tick.\n\n@a\n\nAnother ` tick.',
    '```\ncode\n```\n@a',
    '- ```js\n  code\n  ```\n\n@a',
  ];
  for (const text of bad) assert.equal(check(text).warnings.length, 1, text);
});

test('checkText: mentions that are not allowed give one warning each', () => {
  const { errors, warnings } = check('Install @types/node, @types/node and ask @someone.');
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /@types\/node/);
  assert.match(warnings[1], /@someone/);
});

test('checkText: allowed mentions, mail addresses and package URLs are fine', () => {
  const text = '@axiac @dokl57 a@b.dev https://www.npmjs.com/package/@hardcodevibes/exceljs';
  for (const allowed of [['axiac', 'DOKL57'], '@axiac @DOKL57']) {
    assert.deepEqual(check(text, allowed), { errors: [], warnings: [] });
  }
});

test('the filled templates pass checkText', () => {
  assert.deepEqual(check(issue({}), '@axiac @DOKL57'), { errors: [], warnings: [] });
  const comment = renderComment({ template: commentTemplate, authors, forkPr: 13, version: '5.0.4' });
  const result = check(comment, '@axiac @DOKL57');
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /closes nothing/);
});
