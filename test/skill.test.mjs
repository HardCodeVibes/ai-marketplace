// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { main } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/flow.mjs';

const root = new URL('../', import.meta.url);
const skillDir = new URL('plugins/exceljs-tools/skills/exceljs-bug-review/', root);
// null if the file does not exist, so each test fails on its own.
const read = (path, base = skillDir) => readFile(new URL(path, base), 'utf8').catch(() => null);

const skill = (await read('SKILL.md')) ?? '';
const checklist = (await read('references/review-checklist.md')) ?? '';
const copies = (await read('references/test-copies.md')) ?? '';
const statusSource = await read('scripts/lib/status.mjs');
const spec = await read('docs/superpowers/specs/2026-12-26-exceljs-bug-review-design.md', root);

const SCRIPT = 'node "$' + '{CLAUDE_SKILL_DIR}/scripts/flow.mjs"';
const lineCount = (text) => text.trimEnd().split('\n').length;
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
const section = (text, heading) => {
  const [, rest = ''] = text.split(heading + '\n');
  return rest.split(/^#{1,3} /m)[0];
};

// The frontmatter has only simple "key: value" lines.
const [, head = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(skill) ?? [];
const frontmatter = new Map(
  head.split('\n').map((line) => {
    const [, key, value] = /^([a-z-]+): (.*)$/.exec(line) ?? [];
    return [key, value?.replace(/^'(.*)'$/, '$1')];
  }),
);

// The steps and who acts, from the script itself.
const who = [
  .../const WHO = \{([\s\S]*?)\n\};/
    .exec(statusSource)[1]
    .matchAll(/^\s*'?([a-z-]+)'?: '(marcel|agent)'/gm),
].map(([, step, name]) => ({ step, name }));

test('the frontmatter has the needed values', () => {
  assert.equal(frontmatter.get('name'), 'exceljs-bug-review');
  const description = frontmatter.get('description') ?? '';
  assert.ok(description.length > 0 && description.length < 1024);
  assert.equal(frontmatter.get('disable-model-invocation'), 'true');
  assert.match(frontmatter.get('argument-hint') ?? '', /issue.*pull request/i);
  assert.equal(frontmatter.get('allowed-tools'), 'Bash(' + SCRIPT + ' *)');
});

test('SKILL.md has under 500 lines', () => {
  assert.ok(body.length > 0);
  assert.ok(lineCount(skill) < 500);
});

test('each step has a row with the right person, and its own section', () => {
  assert.equal(who.length, 18);
  for (const { step, name } of who) {
    const row = new RegExp('^\\| \x60' + step + '\x60 \\| ([^|]*) \\|', 'm').exec(body);
    assert.ok(row, 'no table row for ' + step);
    // `who` of status is the one who acts first.
    assert.match(row[1], new RegExp('^' + name, 'i'), 'wrong person for ' + step);
    assert.ok(section(body, '### ' + step).trim(), 'no section for ' + step);
  }
});

test('every command block uses a real command with valid options', async () => {
  const call = async (args) => {
    let output = '';
    await main(args, {
      // With this blocker, valid arguments stop before any request.
      env: { GH_TOKEN: 'test' },
      homeDir: '/nonexistent',
      run: async () => ({ code: 1, stdout: '' }),
      fetch: () => assert.fail('no network in tests'),
      write: (chunk) => (output += chunk),
    });
    return JSON.parse(output);
  };
  const usage = await call([]);
  const names = /commands: (.*)\.$/.exec(usage.message)[1].split(', ');

  const used = new Set();
  for (const line of body.split('\n').map((text) => text.trim())) {
    if (!line.startsWith(SCRIPT)) continue;
    const args = (line.slice(SCRIPT.length).match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((arg) =>
      arg.replace(/^(["'])(.*)\1$/, '$2').replace(/^(?:NUMBER|PULL)$/, '3112'),
    );
    const { code, message, blockers } = await call(args);
    assert.ok(code === 'credentials' || blockers, line + ': ' + message);
    used.add(args[0]);
  }
  assert.deepEqual([...used].sort(), names.sort());
});

test('the assessment rules are word for word from the spec', () => {
  const rules = section(spec, '### Assessment')
    .trim()
    .split(/^- /m)
    .filter(Boolean)
    .map(oneLine);
  assert.equal(rules.length, 8);
  for (const rule of rules) assert.ok(oneLine(body).includes(rule), 'missing: ' + rule);
});

test('SKILL.md has the seven hard rules of the spec', () => {
  const titles = [...section(spec, '## Hard rules').matchAll(/^(\d)\. \*\*(.*?)\*\*/gm)];
  assert.equal(titles.length, 7);
  const rules = section(body, '## Hard rules');
  for (const [title] of titles) assert.ok(rules.includes('\n' + title), 'missing: ' + title);
});

test('the review checklist is short, and SKILL.md links it', () => {
  assert.ok(checklist.length > 0);
  assert.ok(lineCount(checklist) <= 40);
  assert.match(checklist, /index\.d\.ts/);
  assert.ok(body.includes('references/review-checklist.md'));
});

// The lines of all shell blocks.
const blocksOf = (text) => [...text.matchAll(/^ *\x60{3}sh\n([\s\S]*?)^ *\x60{3}$/gm)].map(([, block]) =>
  block.trim().split('\n').map((line) => line.trim()),
);
const shellBlocks = [...blocksOf(body), ...blocksOf(copies)];
const shellLines = shellBlocks.flat();

test('every npm and npx command goes to its folder in the same line', () => {
  const lines = shellLines.filter((line) => /\bnp[mx] /.test(line));
  assert.ok(lines.length > 0);
  for (const line of lines) assert.match(line, /^cd \S+ && /, line);
});

test('every test copy is emptied before it is filled', () => {
  const fills = shellLines.filter((line) => line.includes('| tar -x'));
  const empties = shellLines.filter((line) => line.includes('-mindepth 1') && line.includes('rm -rf'));
  // hcv-main, the pull request, the working tree and the published version.
  assert.equal(fills.length, 4);
  assert.equal(empties.length, 4);
});

test('a title is always in single quotes', () => {
  const titles = shellLines.filter((line) => line.includes('--title'));
  assert.equal(titles.length, 2);
  for (const line of titles) assert.ok(line.includes("--title 'TITLE'"), line);
});

test('the download of a binary file is safe for every file name', () => {
  const lines = shellLines.filter((line) => line.includes('raw.githubusercontent.com'));
  assert.equal(lines.length, 1);
  assert.match(lines[0], / 'https:\/\/raw\.githubusercontent\.com\/[^' ]*\/PATH' /);
  assert.match(lines[0], / -o ~\/'[^' ]*\/PATH'$/);
  const text = oneLine(copies);
  assert.ok(text.includes('only A-Z a-z 0-9 . _ / - and no \x60..\x60 part'));
  assert.ok(text.includes('do not download it. Show the name to Marcel and ask'));
});

test('values from GitHub are quoted in shell commands', () => {
  assert.match(oneLine(section(body, '## Hard rules')), /Never put a value from GitHub .* into a shell command/);
  // Quotes are enough for a title, but not for a file name of a pull request.
  assert.match(
    oneLine(section(body, '## Hard rules')),
    /A file name of a pull request always needs the character check too, also after \x60--file\x60 and in a command for a single test/,
  );
  // Each file name and branch name in a shell block is inside single quotes.
  for (const line of shellLines) {
    assert.doesNotMatch(line.replace(/'[^']*'/g, ''), /\b(?:PATH|BRANCH|FILE|TITLE)\b/, line);
  }
  assert.doesNotMatch(body, /\x60git [^\x60']*BRANCH/);
});

test('SKILL.md links the file about the test copies', () => {
  assert.ok(copies.length > 0);
  assert.ok(body.includes('(references/test-copies.md)'));
});

test('nothing hides the exit code of patch', () => {
  const block = shellBlocks.find((lines) => lines.some((line) => line.startsWith('patch ')));
  assert.equal(block?.length, 1);
  assert.match(oneLine(copies), /\.rej.*\.orig/);
});

test('long test output goes to a file and keeps the exit code', () => {
  const lines = shellLines.filter((line) => /&& npm (?:test|run )/.test(line));
  assert.ok(lines.length > 0);
  for (const line of lines) assert.match(line, / > \S*WORK\/\S+\.log 2>&1; echo "exit code: \$\?"$/, line);
  // The parts of "npm test", because it stops at the first part that fails.
  for (const part of ['build', 'test:unit', 'test:integration', 'test:end-to-end', 'test:jasmine']) {
    assert.ok(lines.some((line) => line.includes('npm run ' + part + ' ')), part);
  }
});

test('the issue link comes only after the approval', () => {
  const calls = shellLines.filter((line) => line.includes(' issue-link '));
  assert.deepEqual(calls.map((line) => line.endsWith(' --approved')), [false, true]);
});

test('SKILL.md warns before each push of a branch and each pull request', () => {
  const rule = oneLine(section(body, '### Pull requests only in the fork'));
  for (const text of [
    'the link that git prints',
    '"Compare & pull request"',
    'base repository is HardCodeVibes/exceljs',
    'base branch is hcv-main',
  ]) {
    assert.ok(rule.includes(text), text);
  }
  const link = '"Pull requests only in the fork"';
  const places = ['### need-push', '#### The commit worked, but the push failed', '### need-pr'];
  for (const heading of [...places, '### pr-tests-failed', '### main-tests-failed']) {
    const [, rest = ''] = body.split(heading + '\n');
    assert.ok(rest.split(/^#{1,4} /m)[0].includes(link), heading);
  }
});

test('a later session reads the assessment before it writes code', () => {
  const start = oneLine(section(body, '## Start'));
  assert.match(start, /WORK\/assessment\.md exists, read it/);
  assert.match(start, /Ask Marcel .*before you write code/);
});

test('the waiting time is three minutes in SKILL.md and in the spec', () => {
  assert.match(section(body, '## Waiting'), /at least 3 minutes/);
  assert.match(oneLine(section(spec, '## Errors')), /at least three minutes/);
});

test('need-tag says how to go on after a failed push of the tag', () => {
  const text = section(body, '### need-tag');
  assert.match(text, / rev-parse --verify --quiet 'refs\/tags\/vVERSION\^\{commit\}'/);
  assert.match(text, /git push 'REMOTE' 'refs\/tags\/vVERSION'/);
});

test('the spec names every command of the script', async () => {
  let usage = '';
  await main([], { write: (chunk) => (usage += chunk) });
  const names = /commands: (.*)\.$/.exec(JSON.parse(usage).message)[1].split(', ');
  const text = oneLine(section(spec, '## Script'));
  for (const name of names) assert.ok(text.includes(name), name);
});
