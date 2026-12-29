// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { main } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/flow.mjs';
import { config, fakeApi, fixture, FORK_API, UPSTREAM_API } from './fake-api.mjs';

const FLOW = fileURLToPath(
  new URL('../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/flow.mjs', import.meta.url),
);

// The saved answers show fork issue 11, pull request 13 and release 5.0.4.
const PULL = fixture('fork-pulls').find(({ number }) => number === 13);
const HEAD_SHA = PULL.head.sha;
const MERGE_SHA = PULL.merge_commit_sha;
const ORIGINAL = fixture('upstream-issue-3112');
const BRANCH = 'fix/11-hyperlink-range';
const NPM = 'https://registry.npmjs.org/@hardcodevibes%2fexceljs';
const RUN_HERE = 'Run this in your exceljs folder, outside of the container.';

const temps = [];
after(() => Promise.all(temps.map((path) => rm(path, { recursive: true, force: true }))));

const forkIssue = (changes) => ({
  number: 11,
  title: ORIGINAL.title,
  user: { login: 'mkloubert', type: 'User' },
  html_url: 'https://github.com/HardCodeVibes/exceljs/issues/11',
  state: 'open',
  body: '@dennev @other\r\n\r\nText\r\n\r\n<!-- upstream-issue: 3112 -->',
  labels: [{ name: 'bug' }],
  assignees: [{ login: 'mkloubert' }],
  type: { name: 'Bug' },
  ...changes,
});

function routes(changes) {
  return {
    [UPSTREAM_API + '/issues/3112']: ORIGINAL,
    [UPSTREAM_API + '/issues/3112/comments?per_page=100']: fixture('upstream-comments-3112'),
    [UPSTREAM_API + '/issues/3112/timeline?per_page=100']: fixture('upstream-timeline-3112'),
    [UPSTREAM_API + '/pulls/3113']: fixture('upstream-pull-3113'),
    [UPSTREAM_API + '/pulls/3113/reviews?per_page=100']: fixture('upstream-reviews-3113'),
    [FORK_API + '/issues?state=all&per_page=100']: [forkIssue()],
    [FORK_API + '/pulls?state=all&per_page=100']: [],
    [FORK_API + '/actions/runs?head_sha=' + HEAD_SHA + '&per_page=100']: fixture('fork-runs'),
    [FORK_API + '/actions/runs?head_sha=' + MERGE_SHA + '&per_page=100']: fixture('fork-runs'),
    ['https://raw.githubusercontent.com/HardCodeVibes/exceljs/' + MERGE_SHA + '/package.json']: {
      version: '5.0.4',
    },
    [NPM]: fixture('npm-package'),
    [FORK_API + '/releases/tags/v5.0.4']: fixture('fork-release'),
    ...changes,
  };
}

const NO_ISSUE = { [FORK_API + '/issues?state=all&per_page=100']: [] };
const MERGED = { [FORK_API + '/pulls?state=all&per_page=100']: fixture('fork-pulls') };
const TAGGED = { 'refs/tags/v5.0.4': MERGE_SHA };

async function setup({ answers, refs = {}, local = [], changed = [], env = {}, run } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'flow-'));
  temps.push(root);
  const homeDir = join(root, 'home');
  const repoDir = join(root, 'repo');
  const workDir = join(root, 'work');
  await Promise.all([homeDir, repoDir].map((path) => mkdir(path)));

  const api = fakeApi(routes(answers));
  const requests = [];
  const gitCalls = [];
  const allRefs = { 'refs/heads/hcv-main': 'a'.repeat(40), ...refs };
  const outputs = {
    remote: 'origin\thttps://github.com/HardCodeVibes/exceljs.git (fetch)\n' +
      'origin\thttps://github.com/HardCodeVibes/exceljs.git (push)\n' +
      'upstream\thttps://github.com/exceljs/exceljs.git (fetch)\n',
    'rev-parse': 'a'.repeat(40) + '\n',
    status: changed.map((path) => ' M ' + path + '\0').join(''),
    branch: local.map((name) => 'refs/heads/' + name + '\n').join(''),
    'ls-remote': Object.entries(allRefs).map(([name, sha]) => sha + '\t' + name + '\n').join(''),
  };
  async function fakeRun(file, args) {
    if (file !== 'git') return { code: 1, stdout: '' };
    gitCalls.push(args);
    const name = args[0] === '-c' ? args[2] : args[0];
    if (name === 'config') return { code: 1, stdout: '' };
    if (args.includes('--abbrev-ref')) return { code: 0, stdout: 'hcv-main\n' };
    return { code: 0, stdout: outputs[name] ?? '' };
  }

  const deps = {
    env,
    homeDir,
    run: run ?? fakeRun,
    config: { ...config, repoDir, workDir },
    fetch: (url, options) => {
      requests.push({ url, method: options.method });
      return api.fetch(url, options);
    },
  };

  async function call(...argv) {
    let text = '';
    const code = await main(argv, { ...deps, write: (chunk) => (text += chunk) });
    return { code, text, json: JSON.parse(text) };
  }
  const work = (name) => join(workDir, '3112', name);
  const read = (name) => readFile(work(name), 'utf8');
  async function input(name, content) {
    await writeFile(join(root, name), content);
    return join(root, name);
  }
  return { call, read, work, input, root, homeDir, workDir, requests, gitCalls };
}

const link = (markdown) => /\]\((https:[^)\s]+)\)/.exec(markdown)?.[1];
const issueArgs = async (flow, assessment = 'The bug is real.') => [
  'issue-link',
  '3112',
  '--assessment',
  await flow.input('assessment.md', assessment),
  '--agent',
  'Claude Code',
  '--pr',
  '3113',
];

// Marcel sees the text of the first call. The second call gives the link.
const approveIssue = async (flow, assessment) => {
  const args = await issueArgs(flow, assessment);
  const first = await flow.call(...args);
  assert.equal(first.code, 0, first.json.message);
  return flow.call(...args, '--approved');
};

const commitArgs = async (flow, ...more) => [
  'commit-commands',
  '3112',
  '--message',
  await flow.input('message.txt', 'Fix the range'),
  '--file',
  'lib/a.js',
  ...more,
];
const coding = () => setup({ local: [BRANCH], changed: ['lib/a.js'] });

test('flow.mjs starts with the license lines', async () => {
  assert.match(await readFile(FLOW, 'utf8'), /^\/\/ Copyright 2026 /);
});

const HCV_PULLS = FORK_API + '/pulls?state=all&per_page=100';
const HEAD_RUNS = FORK_API + '/actions/runs?head_sha=' + HEAD_SHA + '&per_page=100';
const openPull = (changes) => ({ ...PULL, state: 'open', merged_at: null, ...changes });
const testRuns = (conclusion) => ({
  workflow_runs: conclusion
    ? [{ id: 1, name: 'Tests', status: 'completed', conclusion, html_url: 'https://github.com/x' }]
    : [],
});
const withPull = (pull, conclusion = 'success') => ({
  [HCV_PULLS]: [pull],
  [HEAD_RUNS]: testRuns(conclusion),
});

// For each step: may commit-commands run, and may it give the pull request link?
const STEPS = [
  ['need-issue', { answers: NO_ISSUE }, false, false],
  ['done', { answers: { [FORK_API + '/issues?state=all&per_page=100']: [forkIssue({ state: 'closed' })] } }, false, false],
  ['need-branch', {}, false, false],
  ['need-push', { local: [BRANCH] }, true, true],
  ['need-pr', { refs: { ['refs/heads/' + BRANCH]: HEAD_SHA } }, true, true],
  ['pr-closed', { answers: withPull(openPull({ state: 'closed' })) }, false, false],
  ['wrong-base', { answers: withPull(openPull({ base: { ref: 'master' } })) }, false, false],
  ['pr-tests-running', { answers: withPull(openPull(), null) }, true, false],
  ['pr-tests-failed', { answers: withPull(openPull(), 'failure') }, true, false],
  ['need-merge', { answers: withPull(openPull()) }, true, false],
  ['need-tag', { answers: MERGED }, false, false],
  ['need-final-comment', { answers: MERGED, refs: TAGGED }, false, false],
];

test('commit-commands and pr-link work only in their steps', async () => {
  for (const [step, options, commit, pr] of STEPS) {
    const flow = await setup({ ...options, changed: ['lib/a.js'] });
    assert.equal((await flow.call('status', '3112')).json.step, step);
    const body = await flow.input('body.md', 'Refs #11');
    const withPr = ['--title', 'T', '--body', body];
    for (const [argv, allowed] of [
      [await commitArgs(flow), commit],
      [await commitArgs(flow, ...withPr), pr],
      [['pr-link', '3112', ...withPr], pr],
    ]) {
      const { code, json } = await flow.call(...argv);
      const label = step + ': ' + argv.join(' ');
      assert.equal(code, allowed ? 0 : 1, label + ' ' + json.message);
      if (!allowed) {
        assert.equal(json.code, 'wrong-step', label);
        assert.equal(json.details.step, step);
      }
    }
    if (!commit) await assert.rejects(readdir(flow.workDir), { code: 'ENOENT' });
  }
});

test('branch-commands and issue-link do not use an old cache', async () => {
  for (const argv of [['branch-commands'], ['issue-link']]) {
    const flow = await setup(argv[0] === 'issue-link' ? { answers: NO_ISSUE } : {});
    await flow.call('status', '3112');
    const count = flow.requests.length;
    const args = argv[0] === 'issue-link' ? await issueArgs(flow) : [...argv, '3112'];
    assert.equal((await flow.call(...args)).code, 0, argv[0]);
    const again = flow.requests.slice(count).map(({ url }) => url);
    assert.ok(again.includes(FORK_API + '/issues?state=all&per_page=100'), argv[0]);
  }
});

test('issue-link stops when the fork issue exists and keeps the texts', async () => {
  for (const state of ['open', 'closed']) {
    const issues = [forkIssue({ state })];
    const flow = await setup({
      answers: { [FORK_API + '/issues?state=all&per_page=100']: issues },
    });
    await mkdir(flow.work('.'), { recursive: true });
    const names = ['issue.md', 'state.json'];
    for (const name of [...names, 'next-step.md']) await writeFile(flow.work(name), 'old');
    const { code, json } = await flow.call(...(await issueArgs(flow)));

    assert.equal(code, 1);
    assert.equal(json.code, 'issue-exists');
    assert.ok(json.message.includes(issues[0].html_url));
    assert.equal(json.details.url, issues[0].html_url);
    for (const name of names) assert.equal(await flow.read(name), 'old');
    await assert.rejects(flow.read('next-step.md'), { code: 'ENOENT' });
  }
});

test('check shows blockers and warnings when git fails', async () => {
  const run = async (file, args) => ({
    code: file !== 'git' || args[0] === 'config' ? 1 : 127,
    stdout: '',
  });
  for (const env of [{}, { GH_TOKEN: 'secret-value', SSH_AUTH_SOCK: '/tmp/agent' }]) {
    const flow = await setup({ run, env });
    await rm(join(flow.root, 'repo'), { recursive: true });
    const { code, json, text } = await flow.call('check');

    assert.equal(code, 1);
    assert.equal(json.ok, false);
    assert.equal(json.blockers.length, env.GH_TOKEN ? 1 : 0);
    assert.equal(json.warnings.length, env.SSH_AUTH_SOCK ? 1 : 0);
    assert.equal(json.error.code, 'git');
    assert.match(json.error.message, /failed with code 127/);
    assert.ok(!text.includes('secret-value'));
  }
});

test('a hostile issue title stays inside the link and the code block', async () => {
  const title = 'a "b" \'c\' $(id) `id` ${HOME} [d]\n](https://evil.example)\n```\n# e';
  const flow = await setup({
    answers: {
      [UPSTREAM_API + '/issues/3112']: { ...ORIGINAL, title },
      [FORK_API + '/issues?state=all&per_page=100']: [],
    },
  });
  const { json } = await approveIssue(flow);
  assert.match(
    json.url,
    /^https:\/\/github\.com\/HardCodeVibes\/exceljs\/issues\/new\?[\w%+&=.*-]+$/,
  );
  assert.equal(new URL(json.url).searchParams.get('title'), title);
  assert.equal(
    await flow.read('next-step.md'),
    '# Create the issue\n\n[Open the new issue](' + json.url + ')\n\n' +
      "In the form, set the type to 'Bug' before you submit.\n",
  );

  const branching = await setup({
    answers: { [FORK_API + '/issues?state=all&per_page=100']: [forkIssue({ title })] },
  });
  const { code, json: result } = await branching.call('branch-commands', '3112');
  assert.equal(code, 0, result.message);
  assert.match(result.branch, /^fix\/11-[a-z0-9-]+$/);
  assert.doesNotMatch(result.commands, /\$\(id\)|`|\]\(|:\/\//);
  assert.equal(
    await branching.read('next-step.md'),
    '# Create the branch\n\n' + RUN_HERE + '\n\n```sh\n' + result.commands + '\n```\n',
  );
});

test('check prints blockers, warnings, branch, files and hcv-main', async () => {
  const flow = await setup({ changed: ['lib/a.js'] });
  const { code, json } = await flow.call('check');

  assert.equal(code, 0);
  assert.deepEqual(json, {
    ok: true,
    blockers: [],
    warnings: [],
    branch: 'hcv-main',
    changedFiles: ['lib/a.js'],
    hcvMain: { local: 'a'.repeat(40), remote: 'a'.repeat(40), current: true },
  });
});

test('check says that the local hcv-main is old', async () => {
  const flow = await setup({ refs: { 'refs/heads/hcv-main': 'b'.repeat(40) } });

  assert.equal((await flow.call('check')).json.hcvMain.current, false);
});

test('stops with credentials', async () => {
  const secret = 'ghp_verysecretvalue';
  const flow = await setup({ env: { GH_TOKEN: secret } });
  const commands = [
    ['upstream', '3112'],
    ['status', '3112'],
    ['next-version'],
    ['issue-link', '3112', '--assessment', '/none', '--agent', 'A'],
    ['branch-commands', '3112'],
    ['commit-commands', '3112', '--message', '/none', '--file', 'a'],
    ['pr-link', '3112', '--title', 'T', '--body', '/none'],
    ['tag-commands', '3112'],
    ['comment', '3112'],
  ];
  for (const argv of commands) {
    const { code, json, text } = await flow.call(...argv);
    assert.equal(code, 1, argv[0]);
    assert.equal(json.code, 'credentials', argv[0]);
    assert.equal(json.details.blockers.length, 1);
    assert.ok(!text.includes(secret));
  }
  const check = await flow.call('check');
  assert.equal(check.code, 0);
  assert.equal(check.json.blockers.length, 1);
  assert.ok(!check.text.includes(secret));
  // With a credential, nothing goes to GitHub.
  assert.equal(check.json.hcvMain.remote, null);
  assert.equal(check.json.hcvMain.current, null);
  assert.ok(!flow.gitCalls.some((args) => args.includes('ls-remote')));
  assert.deepEqual(flow.requests, []);
});

test('wrong arguments end with exit code 2', async () => {
  const flow = await setup();
  for (const argv of [
    [],
    ['nothing'],
    ['constructor'],
    ['status'],
    ['status', 'abc'],
    ['status', '3112', '3113'],
    ['status', '3112', '--unknown'],
    ['upstream', '3112', '--pr', 'x'],
    ['issue-link', '3112', '--agent', 'A'],
    ['commit-commands', '3112', '--message', '/none'],
    ['pr-link', '3112', '--title', 'T'],
  ]) {
    const { code, json } = await flow.call(...argv);
    assert.equal(code, 2, argv.join(' '));
    assert.equal(json.ok, false);
  }
  assert.deepEqual(flow.requests, []);
});

test('a rate limit prints the reset time', async () => {
  const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' };
  const flow = await setup({
    answers: { [UPSTREAM_API + '/issues/3112']: new Response('{}', { status: 403, headers }) },
  });
  const { code, json } = await flow.call('status', '3112');

  assert.equal(code, 1);
  assert.equal(json.code, 'rate-limit');
  assert.match(json.message, /2027-01-15T08:00:00\.000Z/);
  assert.equal(json.details.resetAt, '2027-01-15T08:00:00.000Z');
});

test('an unexpected error prints no message of that error', async () => {
  const flow = await setup({
    run: async () => {
      throw new TypeError('SECRET-VALUE');
    },
  });
  const { code, json, text } = await flow.call('check');

  assert.equal(code, 1);
  assert.equal(json.code, 'internal');
  assert.ok(!text.includes('SECRET-VALUE'));
});

test('a missing input file is named', async () => {
  const flow = await setup();
  const argv = ['issue-link', '3112', '--assessment', '/no/such/file', '--agent', 'A'];
  const { code, json } = await flow.call(...argv);

  assert.equal(code, 1);
  assert.equal(json.code, 'file');
  assert.match(json.message, /\/no\/such\/file/);
});

test('upstream prints the issue and its pull request', async () => {
  const flow = await setup();
  const { code, json } = await flow.call('upstream', '3112', '--pr', '3113');

  assert.equal(code, 0);
  assert.deepEqual(json.pullRequests.map(({ number }) => number), [3113]);
});

test('status --fresh does not use the cache', async () => {
  const flow = await setup({ answers: NO_ISSUE });
  assert.equal((await flow.call('status', '3112')).json.step, 'need-issue');
  const count = flow.requests.length;

  await flow.call('status', '3112');
  assert.equal(flow.requests.length, count);
  await flow.call('status', '3112', '--fresh');
  assert.equal(flow.requests.length, 2 * count);
  const cache = join(flow.homeDir, '.cache', 'exceljs-bug-review', 'http');
  assert.ok((await readdir(cache)).length > 0);
});

test('next-version uses the fork tags and npm', async () => {
  const flow = await setup({ refs: { 'refs/tags/v6.1.0': MERGE_SHA } });

  assert.equal((await flow.call('next-version')).json.version, '6.1.1');
});

test('issue-link without --approved gives only the text and no link', async () => {
  const flow = await setup({ answers: NO_ISSUE });
  await mkdir(flow.work('.'), { recursive: true });
  await writeFile(flow.work('next-step.md'), '[Open](https://github.com/x/issues/new?title=old)');
  const { code, json, text } = await flow.call(...(await issueArgs(flow)));

  assert.equal(code, 0, json.message);
  assert.equal(json.approved, false);
  assert.equal(json.title, ORIGINAL.title);
  assert.equal(json.text + '\n', await flow.read('issue.md'));
  assert.equal(json.issueFile, flow.work('issue.md'));
  assert.equal(json.nextVersion, '5.0.5');
  assert.deepEqual(json.warnings, []);
  for (const key of ['url', 'nextStep', 'bodyIncluded']) assert.equal(key in json, false, key);
  assert.ok(!text.includes('/issues/new'));
  // The old link is gone, too.
  const names = await readdir(flow.work('.'));
  assert.deepEqual(names.sort(), ['issue.md', 'state.json']);
  for (const name of names) assert.ok(!(await flow.read(name)).includes('/issues/new'), name);
});

test('issue-link --approved needs exactly the text that Marcel saw', async () => {
  const changed = { ...ORIGINAL, title: 'Another title' };
  const cases = [
    ['no text before', async () => {}],
    ['other assessment', async (flow) => flow.call(...(await issueArgs(flow, 'Another text.')))],
    [
      'other title',
      async (flow) => {
        await flow.call(...(await issueArgs(flow)));
        const state = JSON.parse(await flow.read('state.json'));
        await writeFile(flow.work('state.json'), JSON.stringify({ ...state, title: changed.title }));
      },
    ],
  ];
  for (const [name, before] of cases) {
    const flow = await setup({ answers: NO_ISSUE });
    await before(flow);
    await mkdir(flow.work('.'), { recursive: true });
    await writeFile(flow.work('next-step.md'), 'old link');
    const { code, json, text } = await flow.call(...(await issueArgs(flow)), '--approved');

    assert.equal(code, 1, name);
    assert.equal(json.code, 'not-approved', name);
    assert.ok(!text.includes('/issues/new'), name);
    await assert.rejects(flow.read('next-step.md'), { code: 'ENOENT' }, name);
  }
});

test('a bad text leaves no old link', async () => {
  const flow = await setup({ answers: NO_ISSUE });
  await approveIssue(flow);
  const { json } = await flow.call(...(await issueArgs(flow, 'This fixes #3112.')));

  assert.equal(json.code, 'bad-text');
  await assert.rejects(flow.read('next-step.md'), { code: 'ENOENT' });
});

test('issue-link --approved writes issue.md, state.json and next-step.md', async () => {
  const flow = await setup({ answers: NO_ISSUE });
  const { code, json } = await approveIssue(flow);

  assert.equal(code, 0, json.message);
  assert.equal(json.bodyIncluded, true);
  assert.deepEqual(json.warnings, []);
  const url = new URL(json.url);
  assert.equal(url.searchParams.get('title'), ORIGINAL.title);
  const issue = await flow.read('issue.md');
  assert.equal(url.searchParams.get('body') + '\n', issue);
  assert.match(issue, /> The bug is real\./);
  assert.match(issue, /new version 5\.0\.5/);
  assert.match(issue, /issue and pull request/);

  const state = JSON.parse(await flow.read('state.json'));
  assert.equal(state.authors, issue.split('\n')[0]);
  assert.match(state.authors, /^@\S+/);

  const nextStep = await flow.read('next-step.md');
  assert.equal(link(nextStep), json.url);
  assert.match(nextStep, /set the type to 'Bug' before you submit/);
  assert.deepEqual(await readdir(flow.workDir), ['3112']);
  assert.deepEqual((await readdir(join(flow.workDir, '3112'))).sort(), [
    'issue.md',
    'next-step.md',
    'state.json',
  ]);
});

test('a long issue text is not in the link, next-step.md names the file', async () => {
  const flow = await setup({ answers: NO_ISSUE });
  const { json } = await approveIssue(flow, 'Long text. '.repeat(800));

  assert.equal(json.bodyIncluded, false);
  assert.ok(!new URL(json.url).searchParams.has('body'));
  const nextStep = await flow.read('next-step.md');
  assert.ok(nextStep.includes(flow.work('issue.md')));
});

test('a closing word stops issue-link and writes nothing', async () => {
  const flow = await setup({ answers: NO_ISSUE });
  const argv = await issueArgs(flow, 'This fixes #3112.');
  const { code, json } = await flow.call(...argv);

  assert.equal(code, 1);
  assert.equal(json.code, 'bad-text');
  assert.equal(json.details.errors.length, 1);
  await assert.rejects(readdir(flow.workDir), { code: 'ENOENT' });
});

test('a closing word stops pr-link and commit-commands', async () => {
  const flow = await setup({ local: [BRANCH], changed: ['lib/a.js'] });
  const bad = await flow.input('bad.md', 'Fixes #11');
  const good = await flow.input('good.md', 'Refs #11');

  for (const argv of [
    ['pr-link', '3112', '--title', 'T', '--body', bad],
    ['pr-link', '3112', '--title', 'Fix #11', '--body', good],
    ['commit-commands', '3112', '--message', bad, '--file', 'lib/a.js'],
  ]) {
    const { code, json } = await flow.call(...argv);
    assert.equal(code, 1);
    assert.equal(json.code, 'bad-text');
  }
  await assert.rejects(readdir(flow.workDir), { code: 'ENOENT' });
});

test('branch-commands writes the commands into next-step.md', async () => {
  const flow = await setup();
  const { code, json } = await flow.call('branch-commands', '3112');

  assert.equal(code, 0, json.message);
  assert.match(json.branch, /^fix\/11-[a-z0-9-]+$/);
  assert.ok(json.commands.includes("git switch -c '" + json.branch + "'"));
  const nextStep = await flow.read('next-step.md');
  assert.ok(nextStep.includes(RUN_HERE));
  assert.ok(nextStep.includes('\n' + '```' + 'sh\n' + json.commands + '\n' + '```' + '\n'));
});

test('branch-commands needs the step need-branch', async () => {
  for (const options of [{ answers: NO_ISSUE }, { local: [BRANCH] }]) {
    const flow = await setup(options);
    const { code, json } = await flow.call('branch-commands', '3112');
    assert.equal(code, 1);
    assert.equal(json.code, 'wrong-step');
  }
});

test('commit-commands names the files that are not included', async () => {
  const flow = await setup({ local: [BRANCH], changed: ['lib/a.js', 'test/b.js', 'other.txt'] });
  const message = await flow.input('message.txt', 'Fix the range\n\n```\ncode\n```\n');
  const argv = ['commit-commands', '3112', '--message', message, '--file', 'lib/a.js'];
  const { code, json } = await flow.call(...argv, '--file', 'test/b.js');

  assert.equal(code, 0, json.message);
  assert.deepEqual(json.notIncluded, ['other.txt']);
  const nextStep = await flow.read('next-step.md');
  assert.ok(nextStep.includes(RUN_HERE));
  // The message has a code fence. The block needs a longer one.
  const fence = '````';
  assert.ok(nextStep.includes(fence + 'sh\n' + json.commands + '\n' + fence));
  assert.match(nextStep, /other\.txt/);

  const short = await flow.call(...argv, 'test/b.js');
  assert.equal(short.json.commands, json.commands);
});

test('commit-commands with title and body also gives the pull request link', async () => {
  const flow = await coding();
  const body = await flow.input('body.md', 'Refs #11. Thanks @dennev\n');
  const { code, json } = await flow.call(...(await commitArgs(flow, '--title', 'Range', '--body', body)));

  assert.equal(code, 0, json.message);
  assert.equal(json.bodyIncluded, true);
  assert.equal(json.warnings.length, 1);
  assert.deepEqual(json.notIncluded, []);
  assert.equal(new URL(json.url).searchParams.get('title'), 'Range');
  assert.equal(await flow.read('pr.md'), 'Refs #11. Thanks @dennev\n');
  const nextStep = await flow.read('next-step.md');
  const [first, second] = nextStep.split(/^2\. /m);
  assert.match(first, /^1\. Run this in your exceljs folder, outside of the container\./m);
  assert.ok(first.includes(json.commands));
  assert.match(second, /^Open this link, check the text and submit/);
  assert.equal(link(second), json.url);

  // The same link as from pr-link.
  const alone = await flow.call('pr-link', '3112', '--title', 'Range', '--body', body);
  assert.equal(alone.json.url, json.url);
});

test('commit-commands names pr.md when the text is too long for the link', async () => {
  const flow = await coding();
  const body = await flow.input('body.md', 'Long text. '.repeat(800));
  const { json } = await flow.call(...(await commitArgs(flow, '--title', 'Range', '--body', body)));

  assert.equal(json.bodyIncluded, false);
  const [, second] = (await flow.read('next-step.md')).split(/^2\. /m);
  assert.ok(second.includes(flow.work('pr.md')));
});

test('commit-commands needs title and body together', async () => {
  const flow = await coding();
  for (const more of [['--title', 'T'], ['--body', '/none'], ['--title', '', '--body', '/none']]) {
    const { code, json } = await flow.call(...(await commitArgs(flow, ...more)));
    assert.equal(code, 2, more.join(' '));
    assert.equal(json.code, 'usage');
  }
});

test('a bad pull request text stops commit-commands and writes no file', async () => {
  const flow = await coding();
  const good = await flow.input('good.md', 'Refs #11');
  const bad = await flow.input('bad.md', 'Fixes #11');
  for (const more of [
    ['--title', 'T', '--body', bad],
    ['--title', 'Fix #11', '--body', good],
  ]) {
    const { code, json } = await flow.call(...(await commitArgs(flow, ...more)));
    assert.equal(code, 1);
    assert.equal(json.code, 'bad-text');
  }
  await assert.rejects(readdir(flow.workDir), { code: 'ENOENT' });
});

test('commit-commands and pr-link need a branch', async () => {
  const flow = await setup({ changed: ['a'] });
  const text = await flow.input('text.md', 'Text');
  for (const argv of [
    ['commit-commands', '3112', '--message', text, '--file', 'a'],
    ['pr-link', '3112', '--title', 'T', '--body', text],
  ]) {
    assert.equal((await flow.call(...argv)).json.code, 'wrong-step');
  }
});

test('pr-link writes pr.md and next-step.md', async () => {
  const flow = await setup({ local: [BRANCH] });
  const body = await flow.input('body.md', 'Refs #11\n');
  const { code, json } = await flow.call('pr-link', '3112', '--title', 'Range', '--body', body);

  assert.equal(code, 0, json.message);
  assert.equal(json.bodyIncluded, true);
  assert.equal(await flow.read('pr.md'), 'Refs #11\n');
  assert.equal(link(await flow.read('next-step.md')), json.url);
});

test('a long pull request text is not in the link', async () => {
  const flow = await setup({ local: [BRANCH] });
  const body = await flow.input('body.md', 'Long text. '.repeat(800));
  const { json } = await flow.call('pr-link', '3112', '--title', 'Range', '--body', body);

  assert.equal(json.bodyIncluded, false);
  assert.ok((await flow.read('next-step.md')).includes(flow.work('pr.md')));
});

test('tag-commands works only in the step need-tag', async () => {
  const flow = await setup({ answers: MERGED });
  const { code, json } = await flow.call('tag-commands', '3112');
  assert.equal(code, 0, json.message);
  assert.ok(json.commands.includes("git tag 'v5.0.4' '" + MERGE_SHA + "'"));
  assert.ok((await flow.read('next-step.md')).includes(json.commands));

  const early = await setup();
  const wrong = await early.call('tag-commands', '3112');
  assert.equal(wrong.code, 1);
  assert.equal(wrong.json.code, 'wrong-step');
  assert.equal(wrong.json.details.step, 'need-branch');
});

test('tag-commands stops when the version is taken', async () => {
  const flow = await setup({ answers: MERGED, refs: { 'refs/tags/v5.0.4': 'c'.repeat(40) } });

  assert.equal((await flow.call('tag-commands', '3112')).json.code, 'version-taken');
});

test('comment takes the authors from state.json', async () => {
  const flow = await setup({ answers: MERGED, refs: TAGGED });
  await mkdir(flow.work('.'), { recursive: true });
  await writeFile(flow.work('state.json'), JSON.stringify({ authors: '@alice @bob' }));
  const { code, json } = await flow.call('comment', '3112');

  assert.equal(code, 0, json.message);
  const comment = await flow.read('comment.md');
  assert.match(comment, /Thanks a lot, @alice @bob !/);
  assert.match(comment, /pull\/13 is released with version 5\.0\.4/);
  const nextStep = await flow.read('next-step.md');
  assert.equal(link(nextStep), 'https://github.com/HardCodeVibes/exceljs/issues/11');
  assert.ok(nextStep.includes(comment));
  // the comment has a code block, so its own fence is longer
  assert.ok(nextStep.includes(`\x60\x60\x60\x60markdown\n${comment.trimEnd()}\n\x60\x60\x60\x60`));
  assert.ok(nextStep.includes('Paste the text and click "Close with comment".'));
});

test('without state.json, comment takes the authors from the fork issue', async () => {
  const flow = await setup({ answers: MERGED, refs: TAGGED });
  await flow.call('comment', '3112');

  assert.match(await flow.read('comment.md'), /Thanks a lot, @dennev @other !/);
});

test('comment works only in the step need-final-comment', async () => {
  const flow = await setup({ answers: MERGED });

  assert.equal((await flow.call('comment', '3112')).json.code, 'wrong-step');
});

test('only reads', async () => {
  const flows = [
    await setup({ answers: NO_ISSUE }),
    await setup({ local: [BRANCH], changed: ['a'] }),
    await setup(),
    await setup({ answers: MERGED }),
    await setup({ answers: MERGED, refs: TAGGED }),
  ];
  const [fresh, coding, branching, merged, released] = flows;
  const text = await coding.input('text.md', 'Text');
  const results = [
    await fresh.call('check'),
    await fresh.call('upstream', '3112'),
    await fresh.call('status', '3112'),
    await fresh.call('next-version'),
    await approveIssue(fresh),
    await branching.call('branch-commands', '3112'),
    await coding.call('commit-commands', '3112', '--message', text, '--file', 'a'),
    await coding.call('pr-link', '3112', '--title', 'T', '--body', text),
    await merged.call('tag-commands', '3112'),
    await released.call('comment', '3112'),
  ];
  for (const { code, text } of results) assert.equal(code, 0, text);

  const requests = flows.flatMap((flow) => flow.requests);
  assert.ok(requests.length > 0);
  assert.deepEqual([...new Set(requests.map(({ method }) => method))], ['GET']);

  const allowed = [
    ['status'],
    ['branch', '--list'],
    ['rev-parse'],
    ['remote', '-v'],
    ['-c', 'credential.helper=', 'ls-remote'],
    ['ls-remote'],
    ['config', '--get-all'],
    ['config', '-z', '--get-regexp'],
  ];
  const gitCalls = flows.flatMap((flow) => flow.gitCalls);
  assert.ok(gitCalls.length > 0);
  for (const args of gitCalls) {
    const known = allowed.some((start) => start.every((part, i) => args[i] === part));
    assert.ok(known, 'git ' + args.join(' '));
  }
});

test('the script also runs through a symbolic link', async () => {
  const root = await mkdtemp(join(tmpdir(), 'flow-'));
  temps.push(root);
  const link = join(root, 'flow.mjs');
  await symlink(FLOW, link);

  await assert.rejects(promisify(execFile)(process.execPath, [link]), (error) => {
    assert.equal(error.code, 2);
    assert.equal(JSON.parse(error.stdout).code, 'usage');
    return true;
  });
});

test('issue-link removes the old link before anything can fail', async () => {
  const noNetwork = { [UPSTREAM_API + '/issues/3112']: new Response('{}', { status: 500 }) };
  const cases = [
    ['file', NO_ISSUE, '/no/such/file'],
    ['http', { ...NO_ISSUE, ...noNetwork }, null],
  ];
  for (const [expected, answers, assessment] of cases) {
    const flow = await setup({ answers });
    await mkdir(flow.work('.'), { recursive: true });
    await writeFile(flow.work('next-step.md'), 'old link');
    const args = await issueArgs(flow);
    if (assessment) args[args.indexOf('--assessment') + 1] = assessment;
    const { json } = await flow.call(...args);

    assert.equal(json.code, expected);
    await assert.rejects(flow.read('next-step.md'), { code: 'ENOENT' }, expected);
  }
});

// Both the link that git prints and the button on GitHub can lead to the original repository.
const NOT_OTHER_LINKS =
  'Do not use the link that git prints after the push, and do not use the button ' +
  '"Compare & pull request" on GitHub. Both can open a pull request in the original ' +
  'repository exceljs/exceljs.';
const CHECK_BASE =
  'Before you submit, check the top of the page: the base repository must be ' +
  'HardCodeVibes/exceljs, and the base branch must be hcv-main.';

test('each file with a pull request link warns about the original repository', async () => {
  const flow = await coding();
  const body = await flow.input('body.md', 'Refs #11');
  const withPr = ['--title', 'Range', '--body', body];
  for (const argv of [await commitArgs(flow, ...withPr), ['pr-link', '3112', ...withPr]]) {
    const { code, json } = await flow.call(...argv);
    assert.equal(code, 0, json.message);
    const nextStep = await flow.read('next-step.md');
    const at = nextStep.indexOf(json.url);
    // Marcel reads both sentences before the link.
    for (const text of [NOT_OTHER_LINKS, CHECK_BASE]) {
      const found = nextStep.indexOf(text);
      assert.ok(found >= 0 && found < at, argv[0] + ': ' + text);
    }
  }
});

test('a push without a pull request link warns, too', async () => {
  const flow = await coding();
  const { code, json } = await flow.call(...(await commitArgs(flow)));
  assert.equal(code, 0, json.message);
  assert.ok((await flow.read('next-step.md')).includes(NOT_OTHER_LINKS));
});
