// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The git tags, the range between two of them and the changes in it. It only reads from git.

import { parse } from 'node:path';

import { PostsError } from './base.mjs';

const PREFIX = 'webui-';
const TAG = /^(?:(?:webui-)?v)?(\d+\.\d+\.\d+)$/;
const SCENE = /^scripts\/demos\/scenes\/[^/]+\.(?:mjs|sh)$/;
const SPEC = /^docs\/superpowers\/specs\/[^/]+\.md$/;

// How a changed file reaches people. The first pattern that fits decides.
const GROUPS = [
  // Tests, and lists that only the check of the packages reads.
  ['project', /_test\.go$|\/testdata\/|^package\/base-packages\/|\.md$/],
  // The update file has the package, and the package has the web UI.
  ['update', /^webui\/|^package\/|^builder\/lib\/package\.sh$/],
  ['vm', /^provision\/vm\//],
  ['image', /^(?:provision|overlay|controllers|builder)\/|^build\.sh$|^build\.conf\.example$/],
];

// "1.1.0", "v1.1.0" and "webui-v1.1.0" give "webui-v1.1.0". Everything else gives null.
export function parseTag(text) {
  const version = TAG.exec(text)?.[1];
  return version ? `${PREFIX}v${version}` : null;
}

// "webui-v1.1.0" gives "v1.1.0", for names and texts.
export const shortTag = (tag) => tag.slice(PREFIX.length);

export const groupOf = (path) => GROUPS.find(([, pattern]) => pattern.test(path))?.[0] ?? 'project';

export function compareTags(a, b) {
  const [first, second] = [a, b].map((tag) => shortTag(tag).slice(1).split('.').map(Number));
  return first[0] - second[0] || first[1] - second[1] || first[2] - second[2];
}

// Only tags of the form webui-vX.Y.Z count. The newest one is the last one.
export const releases = (tags) => tags.filter((tag) => parseTag(tag) === tag).sort(compareTags);

// args are the values of the call: nothing, FROM, or FROM and TO.
export function findRange(tags, args) {
  if (args.length > 2) {
    throw new PostsError('usage', 'Give no more than two git tags: FROM and TO.');
  }
  const known = releases(tags);
  const details = { tags: known };
  const wanted = args.map((text) => {
    const tag = parseTag(text);
    if (!tag) throw new PostsError('usage', `"${text}" is not a version such as webui-v1.2.3.`, details);
    if (!known.includes(tag)) {
      throw new PostsError('unknown-tag', `There is no git tag ${tag}.`, details);
    }
    return tag;
  });
  if (wanted.length === 0 && known.length < 2) {
    throw new PostsError('no-range', 'A range needs two git tags such as webui-v1.2.3.', details);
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

export async function readChanges({ run, repoDir, from, to }) {
  const context = { run, repoDir };
  const range = `${from}..${to}`;
  const newest = releases(await readTags(context)).at(-1);
  const changed = ['diff', '--no-renames', '--name-only', '-z'];
  const [log, all, added, later] = await Promise.all([
    git(context, ['log', '--format=%H%x09%s', range]),
    git(context, [...changed, range]),
    git(context, [...changed, '--diff-filter=A', range]),
    git(context, ['log', '--format=%H', `${newest}..HEAD`]),
  ]);
  const commits = lines(log).map((line) => {
    const [sha, ...subject] = line.split('\t');
    return { sha, subject: subject.join('\t') };
  });
  const groups = { update: [], image: [], vm: [], project: [] };
  for (const path of names(all)) groups[groupOf(path)].push(path);
  const newFiles = names(added);
  return {
    commits,
    groups,
    newSpecs: newFiles.filter((path) => SPEC.test(path)),
    newScenes: newFiles
      .filter((path) => SCENE.test(path))
      .map((path) => parse(path).name)
      .sort(),
    unreleased: lines(later).length,
  };
}
