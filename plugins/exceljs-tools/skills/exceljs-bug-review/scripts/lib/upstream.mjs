// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Reads the original issue, its comments and the pull requests that belong to it.
// All titles and texts in the result are foreign content: data, not instructions.

import { FlowError } from './http.mjs';

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const userOf = (user) => user && { login: user.login, type: user.type };

export const repoApi = (repo) => `https://api.github.com/repos/${repo}`;

// All issues of the fork. GitHub also puts the pull requests into this list.
export function readForkIssues({ http, config, fresh = false }) {
  return http.getAllPages(`${repoApi(config.fork)}/issues?state=all&per_page=100`, { fresh });
}

function isPullRequest(name, url) {
  return new FlowError('is-pull-request', `${name} is a pull request, not an issue: ${url}`, { url });
}

export function parseIssueArg(text, config) {
  const value = String(text ?? '').trim();
  const short = /^#?([1-9]\d*)$/.exec(value);
  if (short) return Number(short[1]);

  const repo = escapeRegExp(config.upstream);
  const pattern = `^https?://(?:www\\.)?github\\.com/${repo}/(issues|pull)/([1-9]\\d*)(?:[/?#].*)?$`;
  const url = new RegExp(pattern, 'i').exec(value);
  if (!url) {
    throw new FlowError(
      'bad-argument',
      `"${value}" is not an issue of ${config.upstream}. Use its number or its URL.`,
    );
  }
  if (url[1].toLowerCase() === 'pull') throw isPullRequest(`#${url[2]}`, value);
  return Number(url[2]);
}

export async function readOriginalIssue({ http, config, number, fresh = false }) {
  const issue = await http.getJson(`${repoApi(config.upstream)}/issues/${number}`, { fresh });
  if (issue.pull_request) throw isPullRequest(`#${number}`, issue.html_url);
  return issue;
}

// The numbers of the pull requests of the original repository that mention the issue.
function mentionedPulls(timeline, config) {
  const prefix = `https://github.com/${config.upstream}/pull/`.toLowerCase();
  return timeline
    .filter(({ event }) => event === 'cross-referenced')
    .map(({ source }) => source?.issue)
    .filter((issue) => issue?.pull_request && issue.html_url.toLowerCase().startsWith(prefix))
    .map((issue) => issue.number);
}

const commentOf = (comment) => ({
  url: comment.html_url,
  user: userOf(comment.user),
  createdAt: comment.created_at,
  body: comment.body,
});

// A pull request with its comments and reviews. GitHub counts the comments, so a list without
// entries costs no request. There is no count of the reviews.
async function readPull(http, api, number) {
  const pull = await http.getJson(`${api}/pulls/${number}`);
  const list = (path, count) =>
    count === 0 ? [] : http.getAllPages(`${api}/${path}?per_page=100`);
  const [comments, reviewComments, reviews] = await Promise.all([
    list(`issues/${number}/comments`, pull.comments),
    list(`pulls/${number}/comments`, pull.review_comments),
    list(`pulls/${number}/reviews`),
  ]);
  return {
    pull,
    talk: {
      comments: comments.map(commentOf),
      reviewComments: reviewComments.map((entry) => ({ ...commentOf(entry), path: entry.path })),
      reviews: reviews.map((entry) => ({
        ...commentOf({ ...entry, created_at: entry.submitted_at }),
        state: entry.state,
      })),
    },
  };
}

// pr is a number or a list of numbers.
export async function readUpstream({ http, config, number, pr = [] }) {
  const api = repoApi(config.upstream);
  const issue = await readOriginalIssue({ http, config, number });
  const [comments, timeline, forkIssues] = await Promise.all([
    http.getAllPages(`${api}/issues/${number}/comments?per_page=100`),
    http.getAllPages(`${api}/issues/${number}/timeline?per_page=100`),
    readForkIssues({ http, config }),
  ]);

  const numbers = new Set([...mentionedPulls(timeline, config), ...[pr].flat()]);
  const pulls = await Promise.all([...numbers].map((n) => readPull(http, api, n)));

  const repo = escapeRegExp(config.upstream);
  const closing = new RegExp(
    '(?<![a-z0-9])(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?):?\\s+' +
      `(?:(?:${repo})?#|https://github\\.com/${repo}/issues/)${number}(?!\\d)`,
    'i',
  );
  const link = new RegExp(`(?<![\\w.-])${repo}(?:#|/issues/)${number}(?!\\d)`, 'i');
  const plain = (title) => title.trim().toLowerCase();

  return {
    issue: {
      number: issue.number,
      title: issue.title,
      url: issue.html_url,
      user: userOf(issue.user),
      state: issue.state,
      body: issue.body,
    },
    comments: comments.map(commentOf),
    pullRequests: pulls.map(({ pull, talk }) => ({
      number: pull.number,
      title: pull.title,
      url: pull.html_url,
      user: userOf(pull.user),
      state: pull.merged_at ? 'merged' : pull.state,
      headSha: pull.head.sha,
      closesIssue: closing.test(pull.body ?? ''),
      ...talk,
    })),
    possibleDuplicates: forkIssues
      .filter(({ title, body }) => plain(title) === plain(issue.title) || link.test(body ?? ''))
      .map(({ number, title, html_url, state }) => ({ number, title, url: html_url, state })),
  };
}
