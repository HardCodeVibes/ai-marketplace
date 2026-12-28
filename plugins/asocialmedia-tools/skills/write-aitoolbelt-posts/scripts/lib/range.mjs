// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The git tags, the range between two of them and the changes in it. It only reads from git.

import { basename } from 'node:path';

import { PostsError } from './base.mjs';

const TAG = /^v?(\d+\.\d+\.\d+)$/;
const SCENE = /^scripts\/demos\/scenes\/[^/]+\.ts$/;
// The title line of a version in CHANGELOG.md.
const VERSION_TITLE = /^## \[?v?(\d+\.\d+\.\d+)\b/;

// "1.1.0" and "v1.1.0" give "v1.1.0". Everything else gives null.
export function parseTag(text) {
  const version = TAG.exec(text)?.[1];
  return version ? `v${version}` : null;
}

export function compareTags(a, b) {
  const [first, second] = [a, b].map((tag) => tag.replace(/^v/, '').split('.').map(Number));
  return first[0] - second[0] || first[1] - second[1] || first[2] - second[2];
}

// Only tags of the form vX.Y.Z count. The newest one is the last one.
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
  if (wanted.length === 0 && known.length < 2) {
    throw new PostsError('no-range', 'A range needs two git tags such as v1.2.3.', details);
  }
  const [from = known.at(-2), to = known.at(-1)] = wanted;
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

// The sections of the versions after "from", up to and with "to".
function sectionsBetween(changelog, from, to) {
  return changelog
    .split(/^(?=## )/m)
    .filter((section) => {
      const version = VERSION_TITLE.exec(section)?.[1];
      return version && compareTags(version, from) > 0 && compareTags(version, to) <= 0;
    })
    .join('')
    .trim();
}

async function readChangelog(context, from, to) {
  const found = names(await git(context, ['diff', '--name-only', '-z', `${from}..${to}`]));
  // Without a change of the file, there is no new section. The file can also be missing.
  if (!found.includes('CHANGELOG.md')) return { files: found, changelog: '' };
  const text = await git(context, ['show', `${to}:CHANGELOG.md`]);
  return { files: found, changelog: sectionsBetween(text, from, to) };
}

export async function readChanges({ run, repoDir, from, to }) {
  const context = { run, repoDir };
  const range = `${from}..${to}`;
  const newest = releases(await readTags(context)).at(-1);
  const [log, { files, changelog }, added, later] = await Promise.all([
    git(context, ['log', '--format=%H%x09%s', range]),
    readChangelog(context, from, to),
    git(context, ['diff', '--diff-filter=A', '--no-renames', '--name-only', '-z', range]),
    git(context, ['log', '--format=%H', `${newest}..HEAD`]),
  ]);
  const commits = lines(log).map((line) => {
    const [sha, ...subject] = line.split('\t');
    return { sha, subject: subject.join('\t') };
  });
  const newScenes = names(added)
    .filter((path) => SCENE.test(path))
    .map((path) => basename(path, '.ts'));
  return { commits, changelog, files, newScenes, unreleased: lines(later).length };
}
