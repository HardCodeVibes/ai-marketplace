// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Fills the templates, builds the prefilled GitHub links and checks texts before Marcel submits them.

import { FlowError } from './http.mjs';

const MAX_URL_LENGTH = 7000;

export function mentions(users) {
  const logins = new Map();
  for (const user of users) {
    if (!user || user.type === 'Bot') continue;
    const key = user.login.toLowerCase();
    if (!logins.has(key)) logins.set(key, `@${user.login}`);
  }
  return [...logins.values()].join(' ');
}

// authors is a list of GitHub users, or the finished line with the mentions.
const authorsLine = (authors) => (typeof authors === 'string' ? authors.trim() : mentions(authors));

// One pass with a function replacer: "$&" or "<NUMBER>" inside a value stays as it is.
function fill(template, values) {
  return template.replace(/<(?:[A-Z][A-Z ]*|issue and pull request \| issue)>/g, (placeholder) => {
    const value = String(values[placeholder] ?? '').trim();
    if (!value) throw new FlowError('template', `No value for ${placeholder} in the template.`);
    return value;
  });
}

function quote(assessment) {
  const text = String(assessment ?? '').trim();
  if (!text) return '';
  return text
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n');
}

export function renderIssue({
  template,
  authors,
  agent,
  hasPullRequest,
  assessment,
  nextVersion,
  number,
}) {
  const line = authorsLine(authors);
  const base = line ? template : template.replace(/^<AUTHORS>\s*/, '');
  // The template has "> " before the assessment. Every line of the quote brings its own.
  return fill(base.replace('> <SHORT ASSESSMENT>', () => '<SHORT ASSESSMENT>'), {
    '<AUTHORS>': line,
    '<AGENT>': agent,
    '<issue and pull request | issue>': hasPullRequest ? 'issue and pull request' : 'issue',
    '<SHORT ASSESSMENT>': quote(assessment),
    '<NEXT VERSION>': nextVersion,
    '<NUMBER>': number,
  }).trimEnd();
}

export function renderComment({ template, authors, forkPr, version }) {
  const line = authorsLine(authors);
  const base = line ? template : template.replace(/^.*<AUTHORS>.*\n*/m, '');
  return fill(base, {
    '<AUTHORS>': line,
    '<FORK PR>': forkPr,
    '<NEW VERSION>': version,
  }).trimEnd();
}

function prefilled(base, params, body) {
  const full = `${base}?${new URLSearchParams({ ...params, body })}`;
  if (full.length <= MAX_URL_LENGTH) return { url: full, bodyIncluded: true };
  return { url: `${base}?${new URLSearchParams(params)}`, bodyIncluded: false };
}

export function issueLink({ config, title, body }) {
  const params = { title, labels: config.label, assignees: config.assignee };
  return prefilled(`https://github.com/${config.fork}/issues/new`, params, body);
}

export function prLink({ config, branch, title, body }) {
  const path = `${config.branch}...${branch}`.split('/').map(encodeURIComponent).join('/');
  const params = { quick_pull: '1', title, labels: config.label, assignees: config.assignee };
  return prefilled(`https://github.com/${config.fork}/compare/${path}`, params, body);
}

// Closing words are searched in the raw text: a commit message is plain text, so code, quotes and
// comments hide nothing. The words of GitHub, then
// "#N", "GH-N", "owner/repo#N" or the URL of an issue or pull request. \x60 is a backtick.
const CLOSING = new RegExp(
  String.raw`(?<![a-z0-9])(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)(?![a-z0-9])[*_~\x60]*\s*:?[\s*_~\x60]*[\[<]?` +
    String.raw`(?:https?://(?:www\.)?github\.com/(?<urlRepo>[\w.-]+/[\w.-]+)/(?<kind>issues|pull)/\d+` +
    String.raw`|(?<repo>[\w.-]+/[\w.-]+)?#\d+|GH-\d+)`,
  'gi',
);

// "@name" or "@org/team". Not part of a mail address or of a URL path.
const MENTION = /(?<![\w./+])@([a-z0-9][a-z0-9-]*(?:\/[a-z0-9][\w.-]*[a-z0-9])?)(?![\w-])/gi;

// Only the mention warning ignores code. This is a rough reading of Markdown: a wrong result only
// adds or drops a warning. A fence without an end runs to the end of the text. Inline code does not
// go over an empty line.
const FENCE =
  /^[ \t>]*(?:[-+*] +)?(`{3,}(?=[^`\n]*$)|~{3,})[\s\S]*?(?:^[ \t>]*\1|(?![\s\S]))/gm;
const INLINE = /(?<!`)(`+)(?!`)(?:(?!\n[ \t>]*\r?\n)[\s\S])*?(?<!`)\1(?!`)/g;

// allowedMentions is a list of logins, or the line with the mentions.
export function checkText(text, { allowedMentions = [], config }) {
  const names = typeof allowedMentions === 'string' ? allowedMentions.split(/\s+/) : allowedMentions;
  const allowed = new Set(names.map((name) => name.replace(/^@/, '').toLowerCase()));
  const prose = text.replace(FENCE, ' ').replace(INLINE, ' ');

  const errors = [];
  const warnings = [];
  for (const { 0: found, groups } of text.matchAll(CLOSING)) {
    const repo = (groups.urlRepo ?? groups.repo ?? '').toLowerCase();
    const words = `Closing word: "${found.replace(/\s+/g, ' ')}".`;
    // The final comment has "the fix <URL of the pull request>". A pull request of the fork is
    // no issue, so this closes nothing.
    if (groups.kind === 'pull' && repo === config.fork.toLowerCase()) {
      warnings.push(`${words} It links a pull request of the fork, so it closes nothing.`);
      continue;
    }
    const where =
      repo === config.upstream.toLowerCase() ? ' It points to the original repository.' : '';
    errors.push(`${words}${where} Use "Refs" or a plain link.`);
  }

  const unknown = new Map();
  for (const [, name] of prose.matchAll(MENTION)) {
    if (!allowed.has(name.toLowerCase())) unknown.set(name.toLowerCase(), name);
  }
  for (const name of unknown.values()) {
    warnings.push(`GitHub will notify "@${name}". Put it in backticks if this is not wanted.`);
  }

  return { errors, warnings };
}
