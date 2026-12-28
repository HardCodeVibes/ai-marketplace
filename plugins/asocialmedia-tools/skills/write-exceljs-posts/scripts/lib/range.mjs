// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The git tags, the range between two of them and the changes in it. It only reads from git.

import { PostsError } from './base.mjs';

const TAG = /^v?(\d+\.\d+\.\d+(?:-rc\d+)?)$/;

// "5.0.1" and "v5.0.1" give "v5.0.1". Only versions and release candidates count.
// Everything else gives null.
export function parseTag(text) {
  const version = TAG.exec(text)?.[1];
  return version ? `v${version}` : null;
}

// A release candidate such as v5.0.0-rc1 comes before v5.0.0.
export function compareTags(a, b) {
  const [first, second] = [a, b].map((tag) => {
    const [version, candidate] = tag.replace(/^v/, '').split('-rc');
    return [...version.split('.').map(Number), candidate === undefined ? Infinity : Number(candidate)];
  });
  const index = first.findIndex((number, position) => number !== second[position]);
  return index < 0 ? 0 : first[index] - second[index];
}

const isFinal = (tag) => !tag.includes('-rc');
// All tags that a call can name. The newest one is the last one.
const releases = (tags) => tags.filter((tag) => parseTag(tag) === tag).sort(compareTags);

// args are the values of the call: nothing, FROM, or FROM and TO.
export function findRange(tags, args) {
  if (args.length > 2) {
    throw new PostsError('usage', 'Give no more than two git tags: FROM and TO.');
  }
  const known = releases(tags);
  const details = { tags: known };
  const wanted = args.map((text) => {
    const tag = parseTag(text);
    if (!tag) throw new PostsError('usage', `"${text}" is not a version such as v1.2.3.`, details);
    if (!known.includes(tag)) {
      throw new PostsError('unknown-tag', `There is no git tag ${tag}.`, details);
    }
    return tag;
  });
  // Release candidates count only when the call names them.
  const finals = known.filter(isFinal);
  if (finals.length < 2 - wanted.length) {
    throw new PostsError('no-range', 'A range needs two git tags such as v1.2.3.', details);
  }
  const [from = finals.at(-2), to = finals.at(-1)] = wanted;
  if (from === to) {
    throw new PostsError('same-tag', `The range starts and ends at ${from}.`, details);
  }
  if (compareTags(from, to) > 0) {
    throw new PostsError('wrong-order', `${from} is newer than ${to}.`, details);
  }
  return { from, to };
}

async function git({ run, repoDir }, args) {
  const { code, stdout, stderr } = await run('git', args, { cwd: repoDir });
  if (code !== 0) {
    const message = `git ${args[0]} failed in ${repoDir}: ${stderr.trim()}`;
    throw new PostsError('git', message, { args });
  }
  return stdout;
}

const lines = (text) => text.split('\n').filter(Boolean);
// With -z, git prints each name as it is and ends it with a zero byte.
const names = (text) => text.split('\0').filter(Boolean);

export const readTags = async (context) => lines(await git(context, ['tag', '--list']));

export async function readChanges({ run, repoDir, from, to }) {
  const context = { run, repoDir };
  const range = `${from}..${to}`;
  const newest = releases(await readTags(context)).filter(isFinal).at(-1) ?? to;
  const [log, files, later] = await Promise.all([
    // A text can have line breaks, so a zero byte ends each commit.
    git(context, ['log', '--format=%H%x09%s%x09%b%x00', range]),
    git(context, ['diff', '--name-only', '-z', range]),
    git(context, ['log', '--format=%H', `${newest}..HEAD`]),
  ]);
  const commits = names(log)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha, subject, ...body] = entry.split('\t');
      return { sha, subject, body: body.join('\t').trim() };
    });
  return { commits, files: names(files), unreleased: lines(later).length };
}
