// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  nextVersion,
  readStatus,
} from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/status.mjs';
import { config, failsWith, fakeApi, fixture, FORK_API, UPSTREAM_API } from './fake-api.mjs';

// The saved answers show fork issue 11, pull request 13 and release 5.0.4.
// The tests use them as the fix for the original issue 3112.
const BRANCH = 'fix/11-hyperlink-range';
const VERSION = '5.0.4';
const PULL = fixture('fork-pulls').find(({ number }) => number === 13);
const HEAD_SHA = PULL.head.sha;
const MERGE_SHA = PULL.merge_commit_sha;
const TITLE = fixture('upstream-issue-3112').title;

const URLS = {
  original: `${UPSTREAM_API}/issues/3112`,
  issues: `${FORK_API}/issues?state=all&per_page=100`,
  pulls: `${FORK_API}/pulls?state=all&per_page=100`,
  headRuns: `${FORK_API}/actions/runs?head_sha=${HEAD_SHA}&per_page=100`,
  mainRuns: `${FORK_API}/actions/runs?head_sha=${MERGE_SHA}&per_page=100`,
  packageJson: `https://raw.githubusercontent.com/HardCodeVibes/exceljs/${MERGE_SHA}/package.json`,
  npm: 'https://registry.npmjs.org/@hardcodevibes%2fexceljs',
  release: `${FORK_API}/releases/tags/v${VERSION}`,
};

const forkIssue = (changes) => ({
  number: 11,
  title: TITLE,
  user: { login: 'MKloubert', type: 'User' },
  html_url: 'https://github.com/HardCodeVibes/exceljs/issues/11',
  state: 'open',
  body: '@dennev @other\r\n\r\nText\r\n\r\n<!-- upstream-issue: 3112 -->',
  labels: [{ name: 'bug' }],
  assignees: [{ login: 'mkloubert' }],
  type: { name: 'Bug' },
  ...changes,
});
const openPull = (changes) => ({ ...PULL, state: 'open', merged_at: null, ...changes });
const testRun = (changes) => ({
  id: 1,
  name: 'Tests',
  head_branch: BRANCH,
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://github.com/HardCodeVibes/exceljs/actions/runs/1',
  ...changes,
});
const runs = (...list) => ({ workflow_runs: list });
const mainRun = fixture('fork-runs').workflow_runs.find(({ name }) => name === 'Tests');
const releaseRun = fixture('fork-runs').workflow_runs.find(({ name }) => name === 'Release');

// Only the given answers exist. A request for something else fails the test.
function setup({ answers = {}, local = [], refs = {} }) {
  const all = { original: fixture('upstream-issue-3112'), issues: [forkIssue()], ...answers };
  const { http, calls } = fakeApi(
    Object.fromEntries(Object.entries(all).map(([name, answer]) => [URLS[name], answer])),
  );
  const gitCalls = [];
  const git = {
    async localBranches() {
      gitCalls.push('localBranches');
      return local;
    },
    async remoteRefs(repo) {
      gitCalls.push(`remoteRefs ${repo}`);
      return new Map(Object.entries(refs));
    },
  };
  return { http, git, calls, gitCalls };
}

const status = (options) => readStatus({ ...setup(options), config, number: 3112 });

const released = {
  answers: {
    pulls: fixture('fork-pulls'),
    mainRuns: fixture('fork-runs'),
    packageJson: { version: VERSION },
    npm: fixture('npm-package'),
    release: fixture('fork-release'),
  },
  refs: { [`refs/tags/v${VERSION}`]: MERGE_SHA },
};
const releasedWith = (answers) => ({ ...released, answers: { ...released.answers, ...answers } });
const without = (names) => {
  const answers = { ...released.answers };
  for (const name of names) delete answers[name];
  return { ...released, answers };
};

test('need-issue: no fork issue has the marker', async () => {
  const result = await status({ answers: { issues: fixture('fork-issues') } });
  const { step, who, issue, notes } = result;
  assert.equal(result.versionTaken, false);
  assert.deepEqual({ step, who, issue, notes }, {
    step: 'need-issue',
    who: 'agent',
    issue: undefined,
    notes: [],
  });
});

test('the marker of 311 does not match 3112, and the other way round', async () => {
  for (const other of ['311', '31122', '13112']) {
    const body = `<!-- upstream-issue: ${other} -->`;
    const { step } = await status({ answers: { issues: [forkIssue({ body })] } });
    assert.equal(step, 'need-issue', other);
  }
});

test('a pull request with the marker is not the fork issue', async () => {
  const issues = [forkIssue({ pull_request: {} }), forkIssue({ number: 9, body: null })];
  assert.equal((await status({ answers: { issues } })).step, 'need-issue');
});

test('the number of an original pull request is an error', async () => {
  const original = { ...fixture('upstream-issue-3113') };
  await assert.rejects(status({ answers: { original, issues: [] } }), failsWith('is-pull-request'));
});

test('done: the fork issue is closed', async () => {
  const { step, who, issue } = await status({ answers: { issues: [forkIssue({ state: 'closed' })] } });
  assert.equal(step, 'done');
  assert.equal(who, 'agent');
  assert.deepEqual(issue, {
    number: 11,
    url: 'https://github.com/HardCodeVibes/exceljs/issues/11',
    title: TITLE,
    authorsLine: '@dennev @other',
  });
});

test('authorsLine is empty when the first line has no mention', async () => {
  const issues = [
    forkIssue({ state: 'closed', body: 'FYI: hello\n@later\n<!-- upstream-issue: 3112 -->' }),
  ];
  assert.equal((await status({ answers: { issues } })).issue.authorsLine, '');
});

test('an open issue wins over a closed one', async () => {
  const issues = [forkIssue({ number: 12, state: 'closed' }), forkIssue()];
  const result = await status({ answers: { issues, pulls: [] } });
  assert.equal(result.step, 'need-branch');
  assert.equal(result.issue.number, 11);
  assert.deepEqual(result.notes, []);
});

test('two open issues give a note', async () => {
  const issues = [forkIssue({ number: 12 }), forkIssue()];
  const { issue, notes } = await status({ answers: { issues, pulls: [] } });
  assert.equal(issue.number, 11);
  assert.deepEqual(notes, ['More than one open issue has the marker: #11, #12. This check uses #11.']);
});

test('an issue of another person with the marker only gives a note', async () => {
  const foreign = {
    number: 5,
    html_url: 'https://github.com/HardCodeVibes/exceljs/issues/5',
    body: '@attacker\n<!-- upstream-issue: 3112 -->',
    labels: [],
  };
  const note =
    'This issue has the marker, but mkloubert did not open it. It is ignored: ' + foreign.html_url;
  for (const user of [{ login: 'attacker', type: 'User' }, null]) {
    for (const state of ['open', 'closed']) {
      const other = forkIssue({ ...foreign, user, state });

      const alone = await status({ answers: { issues: [other] } });
      assert.deepEqual([alone.step, alone.issue, alone.notes], ['need-issue', undefined, [note]]);

      const both = await status({ answers: { issues: [other, forkIssue()], pulls: [] } });
      assert.equal(both.step, 'need-branch');
      assert.equal(both.issue.number, 11);
      assert.equal(both.issue.authorsLine, '@dennev @other');
      assert.deepEqual(both.notes, [note]);
    }
  }
});

test('need-branch: no pull request and no branch', async () => {
  const { http, git, gitCalls } = setup({
    answers: { pulls: [] },
    local: ['hcv-main', 'fix/1-a', 'fix/110-b', 'x/fix/11-c'],
    refs: { 'refs/heads/fix/110-b': 'a', 'refs/tags/fix/11-c': 'b' },
  });
  const { step, who, branch } = await readStatus({ http, git, config, number: 3112 });
  assert.deepEqual([step, who, branch], ['need-branch', 'marcel', undefined]);
  assert.deepEqual(gitCalls.sort(), ['localBranches', 'remoteRefs HardCodeVibes/exceljs']);
});

test('need-push: the branch is only local', async () => {
  const { step, who, branch } = await status({ answers: { pulls: [] }, local: [BRANCH] });
  assert.deepEqual([step, who, branch], ['need-push', 'agent', BRANCH]);
});

test('need-pr: the branch is on GitHub', async () => {
  const refs = { [`refs/heads/${BRANCH}`]: HEAD_SHA };
  for (const local of [[], ['fix/11-another', BRANCH]]) {
    const { step, who, branch } = await status({ answers: { pulls: [] }, local, refs });
    assert.deepEqual([step, who, branch], ['need-pr', 'marcel', BRANCH]);
  }
});

test('a pull request from another fork or for another issue does not count', async () => {
  const pulls = [
    openPull({ head: { ...PULL.head, repo: { full_name: 'other/exceljs' } } }),
    openPull({ head: { ...PULL.head, repo: null } }),
    openPull({ head: { ...PULL.head, ref: 'fix/110-other' } }),
  ];
  assert.equal((await status({ answers: { pulls } })).step, 'need-branch');
});

test('pr-closed: the pull request is closed without a merge', async () => {
  const pulls = [openPull({ state: 'closed' })];
  const { step, who, pr, branch } = await status({ answers: { pulls } });
  assert.deepEqual([step, who, branch], ['pr-closed', 'marcel', BRANCH]);
  assert.deepEqual(pr, {
    number: 13,
    url: 'https://github.com/HardCodeVibes/exceljs/pull/13',
    title: PULL.title,
    headSha: HEAD_SHA,
    mergeSha: null,
  });
});

test('a newer open pull request wins over a closed or merged one', async () => {
  for (const old of [openPull({ state: 'closed' }), PULL]) {
    const pulls = [openPull({ number: 14 }), old];
    const { step, pr } = await status({ answers: { pulls, headRuns: runs(testRun()) } });
    assert.equal(step, 'need-merge');
    assert.equal(pr.number, 14);
  }
});

test('a merged pull request wins over a newer one that is closed', async () => {
  const pulls = [openPull({ number: 14, state: 'closed' }), PULL];
  const { step, pr } = await status({ answers: { pulls, mainRuns: runs() } });
  assert.equal(step, 'main-tests-running');
  assert.equal(pr.number, 13);
});

test('wrong-base: the pull request does not go to hcv-main', async () => {
  const pulls = [openPull({ base: { ref: 'master' } })];
  const { step, who } = await status({ answers: { pulls } });
  assert.deepEqual([step, who], ['wrong-base', 'marcel']);
});

const RUNS = [
  ['no run yet', [], 'running'],
  ['only another workflow', [testRun({ name: 'Other' })], 'running'],
  ['a queued run', [testRun({ status: 'queued', conclusion: null })], 'running'],
  ['a failed run', [testRun({ conclusion: 'failure' })], 'failed'],
  ['a cancelled run', [testRun({ conclusion: 'cancelled' })], 'failed'],
  ['a newer failed run', [testRun(), testRun({ id: 2, conclusion: 'failure' })], 'failed'],
  ['a newer green run', [testRun({ conclusion: 'failure' }), testRun({ id: 2 })], 'green'],
];

for (const [name, list, state] of RUNS) {
  const prStep = state === 'green' ? 'need-merge' : `pr-tests-${state}`;
  test(`${prStep}: ${name}`, async () => {
    const answers = { pulls: [openPull()], headRuns: runs(...list) };
    const { step, who } = await status({ answers });
    assert.deepEqual([step, who], [prStep, state === 'green' ? 'marcel' : 'agent']);
  });

  const mainStep = state === 'green' ? 'need-tag' : `main-tests-${state}`;
  test(`${mainStep}: ${name} on hcv-main`, async () => {
    const answers = { pulls: [PULL], mainRuns: runs(...list) };
    if (state === 'green') answers.packageJson = { version: VERSION };
    const { step, who, pr } = await status({ answers });
    assert.deepEqual([step, who], [mainStep, state === 'green' ? 'marcel' : 'agent']);
    assert.equal(pr.mergeSha, MERGE_SHA);
  });
}

test('a failed run gives a note with its URL', async () => {
  const answers = { pulls: [openPull()], headRuns: runs(testRun({ conclusion: 'cancelled' })) };
  assert.deepEqual((await status({ answers })).notes, [
    'The run of "Tests" ended with "cancelled": https://github.com/HardCodeVibes/exceljs/actions/runs/1',
  ]);
});

test('need-tag: the flow goes on when the fix branch is deleted', async () => {
  const options = without(['npm', 'release']);
  const { http, git, gitCalls } = setup({ ...options, refs: {} });
  const result = await readStatus({ http, git, config, number: 3112 });
  const { step, who, version, branch, notes, versionTaken } = result;
  assert.equal(versionTaken, false);
  assert.deepEqual([step, who, version, branch], ['need-tag', 'marcel', VERSION, BRANCH]);
  assert.deepEqual(notes, []);
  assert.deepEqual(gitCalls, ['remoteRefs HardCodeVibes/exceljs']);
});

test('need-tag: the tag exists on another commit', async () => {
  const options = {
    ...without(['npm', 'release']),
    refs: { 'refs/tags/v5.0.5': HEAD_SHA },
  };
  options.answers.packageJson = { version: '5.0.5' };
  const { step, notes, versionTaken } = await status(options);
  assert.equal(step, 'need-tag');
  assert.equal(versionTaken, true);
  assert.deepEqual(notes, ['Version 5.0.5 is already used. Raise the version first.']);
});

test('a package.json without a version is an error', async () => {
  await assert.rejects(status(releasedWith({ packageJson: {} })), failsWith('bad-version'));
});

test('release-running and release-failed: the newest run for the tag', async () => {
  const cases = [
    [[], 'release-running'],
    [[{ ...releaseRun, head_branch: 'v5.0.3' }], 'release-running'],
    [[{ ...releaseRun, status: 'in_progress', conclusion: null }], 'release-running'],
    [[releaseRun, { ...releaseRun, id: releaseRun.id + 1, conclusion: 'failure' }], 'release-failed'],
  ];
  for (const [list, expected] of cases) {
    const options = without(['npm', 'release']);
    options.answers.mainRuns = runs(mainRun, ...list);
    const { step, who, version } = await status(options);
    assert.deepEqual([step, who, version], [expected, 'agent', VERSION]);
  }
});

test('need-npm-approval: the version is not on npm', async () => {
  for (const npm of [{ versions: { '5.0.3': {} } }, null]) {
    const options = without(['release']);
    options.answers.npm = npm;
    const { step, who } = await status(options);
    assert.deepEqual([step, who], ['need-npm-approval', 'marcel']);
  }
});

test('need-release-publish: there is no public release', async () => {
  for (const release of [null, { ...fixture('fork-release'), draft: true }]) {
    const { step, who } = await status(releasedWith({ release }));
    assert.deepEqual([step, who], ['need-release-publish', 'marcel']);
  }
});

test('need-final-comment: the release is public and the issue is open', async () => {
  const { http, git, calls } = setup(released);
  const result = await readStatus({ http, git, config, number: 3112 });
  assert.deepEqual(result, {
    step: 'need-final-comment',
    who: 'marcel',
    issue: {
      number: 11,
      url: 'https://github.com/HardCodeVibes/exceljs/issues/11',
      title: TITLE,
      authorsLine: '@dennev @other',
    },
    branch: BRANCH,
    pr: {
      number: 13,
      url: 'https://github.com/HardCodeVibes/exceljs/pull/13',
      title: PULL.title,
      headSha: HEAD_SHA,
      mergeSha: MERGE_SHA,
    },
    version: VERSION,
    versionTaken: false,
    notes: [],
  });
  assert.equal(calls.length, new Set(calls).size, 'each page is read once');
});

test('notes name what is missing on the fork issue', async () => {
  const issues = [forkIssue({ title: 'Other', labels: [], assignees: [], type: null })];
  const { notes } = await status({ answers: { issues, pulls: [] } });
  assert.deepEqual(notes, [
    'The issue has no label "bug".',
    'The issue is not assigned to mkloubert.',
    'The type of the issue is not "Bug".',
    `The title of the issue differs from the original: "${TITLE}"`,
  ]);
});

test('a rate limit in the middle is an error and not a wrong step', async () => {
  const mainRuns = new Response('{}', {
    status: 403,
    headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798327509' },
  });
  await assert.rejects(status(releasedWith({ mainRuns })), failsWith('rate-limit'));
});

test('fresh goes to every request', async () => {
  for (const fresh of [undefined, true]) {
    const { http, git } = setup(released);
    const seen = [];
    const spy = {
      getJson: (url, options) => (seen.push(options.fresh), http.getJson(url, options)),
      getAllPages: (url, options) => (seen.push(options.fresh), http.getAllPages(url, options)),
    };
    await readStatus({ http: spy, git, config, number: 3112, fresh });
    assert.equal(seen.length, 6);
    assert.ok(seen.every((value) => value === Boolean(fresh)));
  }
});

test('a version that is not X.Y.Z is an error, and the value is not in the message', async () => {
  for (const version of ['v5.0.4', '5.0', '5.0.4-rc.1', '5.0.4\n', "5.0.4'; id; '", 504, ['5.0.4'], '']) {
    await assert.rejects(status(releasedWith({ packageJson: { version } })), (error) => {
      assert.equal(error.code, 'bad-version', JSON.stringify(version));
      if (String(version)) assert.ok(!error.message.includes(String(version)));
      assert.ok(!JSON.stringify(error.details ?? {}).includes('; id;'));
      return true;
    });
  }
});

test('nextVersion adds one patch to the highest stable version', () => {
  assert.equal(nextVersion(['5.0.4', '5.0.10', '4.4.0-rc.0']), '5.0.11');
  assert.equal(nextVersion(['5.0.9', '6.0.0-rc.1', '4.10.0']), '5.0.10');
  assert.equal(nextVersion(['v5.0.4', '5.0.3']), '5.0.5');
  assert.equal(nextVersion(Object.keys(fixture('npm-package').versions)), '5.0.5');
});

test('nextVersion needs a stable version', () => {
  assert.throws(() => nextVersion([]), failsWith('no-version'));
  assert.throws(() => nextVersion(['5.0.0-rc0', 'latest']), failsWith('no-version'));
});

// GitHub allows 60 anonymous requests per hour. Only the API host counts.
test('each step asks the API only for what it needs', async () => {
  const running = runs(testRun({ status: 'queued', conclusion: null }));
  const failed = runs(testRun({ conclusion: 'failure' }));
  const beforeRelease = without(['npm', 'release']);
  const withRuns = (list) => ({
    ...beforeRelease,
    answers: { ...beforeRelease.answers, mainRuns: runs(mainRun, ...list) },
  });
  const cases = {
    'need-issue': [{ answers: { issues: [] } }, 2],
    done: [{ answers: { issues: [forkIssue({ state: 'closed' })] } }, 1],
    'need-branch': [{ answers: { pulls: [] } }, 3],
    'need-push': [{ answers: { pulls: [] }, local: [BRANCH] }, 2],
    'need-pr': [{ answers: { pulls: [] }, refs: { ['refs/heads/' + BRANCH]: HEAD_SHA } }, 2],
    'pr-closed': [{ answers: { pulls: [openPull({ state: 'closed' })] } }, 2],
    'wrong-base': [{ answers: { pulls: [openPull({ base: { ref: 'master' } })] } }, 2],
    'pr-tests-running': [{ answers: { pulls: [openPull()], headRuns: running } }, 3],
    'pr-tests-failed': [{ answers: { pulls: [openPull()], headRuns: failed } }, 3],
    'need-merge': [{ answers: { pulls: [openPull()], headRuns: runs(testRun()) } }, 3],
    'main-tests-running': [{ answers: { pulls: [PULL], mainRuns: running } }, 3],
    'main-tests-failed': [{ answers: { pulls: [PULL], mainRuns: failed } }, 3],
    'need-tag': [{ ...beforeRelease, refs: {} }, 3],
    'release-running': [withRuns([]), 3],
    'release-failed': [withRuns([{ ...releaseRun, conclusion: 'failure' }]), 3],
    'need-npm-approval': [releasedWith({ npm: null }), 3],
    'need-release-publish': [releasedWith({ release: null }), 4],
    'need-final-comment': [released, 4],
  };
  const counted = {};
  const expected = {};
  for (const [name, [options, count]] of Object.entries(cases)) {
    const { http, git, calls } = setup(options);
    const { step } = await readStatus({ http, git, config, number: 3112, fresh: true });
    counted[step] = calls.filter((url) => url.startsWith('https://api.github.com/')).length;
    expected[name] = count;
  }
  assert.deepEqual(counted, expected);
});
