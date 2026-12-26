// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseIssueArg,
  readUpstream,
} from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/upstream.mjs';
import { config, failsWith, fakeApi, fixture, FORK_API, UPSTREAM_API } from './fake-api.mjs';

function routes(changes = {}) {
  return {
    [`${UPSTREAM_API}/issues/3112`]: fixture('upstream-issue-3112'),
    [`${UPSTREAM_API}/issues/3112/comments?per_page=100`]: fixture('upstream-comments-3112'),
    [`${UPSTREAM_API}/issues/3112/timeline?per_page=100`]: fixture('upstream-timeline-3112'),
    [`${UPSTREAM_API}/pulls/3113`]: fixture('upstream-pull-3113'),
    [`${UPSTREAM_API}/pulls/3113/reviews?per_page=100`]: fixture('upstream-reviews-3113'),
    [`${FORK_API}/issues?state=all&per_page=100`]: fixture('fork-issues'),
    ...changes,
  };
}

const read = (changes, options) =>
  readUpstream({ http: fakeApi(routes(changes)).http, config, number: 3112, ...options });

test('parseIssueArg accepts a number, #number and the URL of the original issue', () => {
  for (const text of [
    '3112',
    '#3112',
    ' 3112 ',
    'https://github.com/exceljs/exceljs/issues/3112',
    'https://github.com/ExcelJS/exceljs/issues/3112/',
    'https://github.com/exceljs/exceljs/issues/3112#issuecomment-1',
    'https://github.com/exceljs/exceljs/issues/3112?x=1',
  ]) {
    assert.equal(parseIssueArg(text, config), 3112, text);
  }
});

test('parseIssueArg refuses everything else', () => {
  for (const text of [
    'abc',
    '',
    '0',
    '-1',
    '3112abc',
    '31 12',
    'https://github.com/HardCodeVibes/exceljs/issues/3112',
    'https://github.com/exceljs/exceljs-other/issues/3112',
    'https://example.com/exceljs/exceljs/issues/3112',
    'https://github.com/exceljs/exceljs/issues/3112abc',
    undefined,
  ]) {
    assert.throws(() => parseIssueArg(text, config), failsWith('bad-argument'), String(text));
  }
});

test('parseIssueArg says that a URL is a pull request', () => {
  assert.throws(
    () => parseIssueArg('https://github.com/exceljs/exceljs/pull/3113', config),
    failsWith('is-pull-request'),
  );
});

test('the number of a pull request is an error with its URL', async () => {
  const url = 'https://github.com/exceljs/exceljs/pull/3113';
  const { http, calls } = fakeApi({
    [`${UPSTREAM_API}/issues/3113`]: fixture('upstream-issue-3113'),
  });

  await assert.rejects(readUpstream({ http, config, number: 3113 }), (error) => {
    assert.equal(error.code, 'is-pull-request');
    assert.equal(error.details.url, url);
    assert.ok(error.message.includes(url));
    return true;
  });
  assert.equal(calls.length, 1);
});

test('finds the pull request of issue 3112, but not the one of another repository', async () => {
  const result = await read();

  assert.equal(result.issue.number, 3112);
  assert.equal(result.issue.url, 'https://github.com/exceljs/exceljs/issues/3112');
  assert.deepEqual(result.issue.user, { login: 'dennev', type: 'User' });
  assert.match(result.issue.body, /U\+FFFF/);
  assert.deepEqual(result.comments, []);
  assert.deepEqual(result.pullRequests, [
    {
      number: 3113,
      title: 'fix: remove U+FFFE and U+FFFF when writing XML',
      url: 'https://github.com/exceljs/exceljs/pull/3113',
      user: { login: 'dennev', type: 'User' },
      state: 'open',
      headSha: 'e1620f48e4efb7efc26abe75223cd6bf1afd4b2f',
      closesIssue: true,
      comments: [],
      reviewComments: [],
      reviews: [],
    },
  ]);
  assert.deepEqual(result.possibleDuplicates, []);
});

test('gives the comments with their authors', async () => {
  const comment = {
    html_url: 'https://github.com/exceljs/exceljs/issues/3112#issuecomment-1',
    user: { login: 'somebody', type: 'User', id: 1 },
    created_at: '2026-11-12T00:00:00Z',
    body: 'Same here',
  };
  const { comments } = await read({
    [`${UPSTREAM_API}/issues/3112/comments?per_page=100`]: [comment, { ...comment, user: null }],
  });

  const expected = {
    url: comment.html_url,
    user: { login: 'somebody', type: 'User' },
    createdAt: comment.created_at,
    body: 'Same here',
  };
  assert.deepEqual(comments, [expected, { ...expected, user: null }]);
});

test('gives the comments and reviews of a pull request', async () => {
  const url = 'https://github.com/exceljs/exceljs/pull/3113';
  const user = { login: 'somebody', type: 'User', id: 1 };
  const time = '2026-11-12T00:00:00Z';
  const { pullRequests } = await read({
    [`${UPSTREAM_API}/pulls/3113`]: {
      ...fixture('upstream-pull-3113'),
      comments: 1,
      review_comments: 1,
    },
    [`${UPSTREAM_API}/issues/3113/comments?per_page=100`]: [
      { html_url: `${url}#issuecomment-1`, user, created_at: time, body: 'One' },
    ],
    [`${UPSTREAM_API}/pulls/3113/comments?per_page=100`]: [
      { html_url: `${url}#discussion_r2`, user, created_at: time, body: 'Two', path: 'lib/a.js' },
    ],
    [`${UPSTREAM_API}/pulls/3113/reviews?per_page=100`]: [
      {
        html_url: `${url}#pullrequestreview-3`,
        user: null,
        submitted_at: time,
        body: 'Three',
        state: 'CHANGES_REQUESTED',
      },
    ],
  });

  const by = { login: 'somebody', type: 'User' };
  const [pull] = pullRequests;
  assert.deepEqual(pull.comments, [
    { url: `${url}#issuecomment-1`, user: by, createdAt: time, body: 'One' },
  ]);
  assert.deepEqual(pull.reviewComments, [
    { url: `${url}#discussion_r2`, user: by, createdAt: time, body: 'Two', path: 'lib/a.js' },
  ]);
  assert.deepEqual(pull.reviews, [
    {
      url: `${url}#pullrequestreview-3`,
      user: null,
      createdAt: time,
      body: 'Three',
      state: 'CHANGES_REQUESTED',
    },
  ]);
});

test('a pull request without comments costs two requests', async () => {
  const { http, calls } = fakeApi(routes());
  await readUpstream({ http, config, number: 3112 });

  assert.deepEqual(
    calls.filter((url) => url.includes('3113')),
    [`${UPSTREAM_API}/pulls/3113`, `${UPSTREAM_API}/pulls/3113/reviews?per_page=100`],
  );
});

test('lists closed and merged pull requests with their state', async () => {
  const pull = fixture('upstream-pull-3113');
  const url = `${UPSTREAM_API}/pulls/3113`;

  const closed = await read({ [url]: { ...pull, state: 'closed' } });
  assert.equal(closed.pullRequests[0].state, 'closed');

  const merged = await read({
    [url]: { ...pull, state: 'closed', merged_at: '2026-11-12T00:00:00Z' },
  });
  assert.equal(merged.pullRequests[0].state, 'merged');
});

test('a given pull request is always in the list, and only once', async () => {
  const other = { ...fixture('upstream-pull-3113'), number: 3200, body: 'Refs #3112' };
  const changes = {
    [`${UPSTREAM_API}/pulls/3200`]: other,
    [`${UPSTREAM_API}/pulls/3200/reviews?per_page=100`]: [],
  };

  const one = await read(changes, { pr: 3200 });
  assert.deepEqual(
    one.pullRequests.map((pull) => [pull.number, pull.closesIssue]),
    [
      [3113, true],
      [3200, false],
    ],
  );

  const two = await read(changes, { pr: [3113, 3200] });
  assert.deepEqual(
    two.pullRequests.map((pull) => pull.number),
    [3113, 3200],
  );

  const noTimeline = { [`${UPSTREAM_API}/issues/3112/timeline?per_page=100`]: [] };
  const alone = await read(noTimeline, { pr: 3113 });
  assert.equal(alone.pullRequests[0].number, 3113);
});

test('closesIssue needs a closing word before exactly this issue', async () => {
  const cases = [
    ['Fixes #3112.', true],
    ['closes: #3112', true],
    ['Resolved exceljs/exceljs#3112', true],
    ['Fix https://github.com/exceljs/exceljs/issues/3112', true],
    ['Fixes #31123', false],
    ['Fixes other/repo#3112', false],
    ['See #3112', false],
    ['prefix #3112', false],
    [null, false],
  ];
  for (const [body, expected] of cases) {
    const pull = { ...fixture('upstream-pull-3113'), body };
    const { pullRequests } = await read({ [`${UPSTREAM_API}/pulls/3113`]: pull });
    assert.equal(pullRequests[0].closesIssue, expected, String(body));
  }
});

test('possibleDuplicates has fork entries with the same title or a link to the original', async () => {
  const entry = (number, title, body) => ({
    ...fixture('fork-issues')[0],
    number,
    title,
    body,
    html_url: `https://github.com/HardCodeVibes/exceljs/issues/${number}`,
  });
  const { possibleDuplicates } = await read({
    [`${FORK_API}/issues?state=all&per_page=100`]: [
      entry(1, fixture('upstream-issue-3112').title.toUpperCase(), null),
      entry(2, 'A', 'From https://github.com/exceljs/exceljs/issues/3112.'),
      entry(3, 'B', 'See exceljs/exceljs#3112'),
      entry(4, 'C', 'From https://github.com/exceljs/exceljs/issues/31120'),
      entry(5, 'D', null),
    ],
  });

  assert.deepEqual(
    possibleDuplicates.map(({ number }) => number),
    [1, 2, 3],
  );
  assert.deepEqual(possibleDuplicates[1], {
    number: 2,
    title: 'A',
    url: 'https://github.com/HardCodeVibes/exceljs/issues/2',
    state: 'closed',
  });
});
