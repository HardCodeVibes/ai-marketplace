// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Builds command blocks that a person copies into sh, bash or zsh.
// This module only builds text. It never runs git.

import { FlowError } from './http.mjs';

const SLUG_LENGTH = 40;
// Git reads these characters in a file name as a pattern.
const PATHSPEC_PATTERN = /[*?[\\]|^:/;

export function shellQuote(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'";
}

export function branchName(issueNumber, title) {
  const slug = title
    .replace(/^\s*\[[^\]]*\]/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, SLUG_LENGTH)
    .replace(/-$/, '');
  return 'fix/' + issueNumber + '-' + (slug || 'issue');
}

// An error stops the block.
const block = (commands) => commands.join(' && \\\n');

// Gives the host and "owner/name" in lower case, for URLs with a scheme,
// for "user@host:path" and for folders.
function parseUrl(url) {
  const match =
    /^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?([^/:]*)(?::\d*)?(.*)$/i.exec(url) ??
    /^(?:[^/]*@)?([^/:]+):(.*)$/.exec(url);
  const [host, path] = match ? [match[1], match[2]] : ['', url];
  const repo = path
    .toLowerCase()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .split('/')
    .filter(Boolean)
    .slice(-2)
    .join('/');
  return { host: host.toLowerCase(), repo };
}

const isRepo = (url, repo) => parseUrl(url).repo === repo.toLowerCase();

// Each name once. A name is left out if one of its URLs is the original repository.
function allowedRemotes(config, remotes) {
  const original = new Set(
    remotes.filter(({ url }) => isRepo(url, config.upstream)).map(({ name }) => name),
  );
  return remotes.filter(({ name }) => !original.has(name));
}

function forkRemote(config, remotes) {
  const found = allowedRemotes(config, remotes).filter(({ url }) => isRepo(url, config.fork));
  // A mirror on another host can have the same owner and name.
  const remote = found.find(({ url }) => parseUrl(url).host.endsWith('github.com')) ?? found[0];
  if (!remote) {
    throw new FlowError('no-fork-remote', 'No git remote points to ' + config.fork + '. Add one.');
  }
  return remote.name;
}

export function branchCommands({ config, remotes, branch }) {
  const remote = shellQuote(forkRemote(config, remotes));
  const base = shellQuote(config.branch);
  return block([
    'git fetch ' + remote,
    'git switch ' + base,
    'git pull --ff-only ' + remote + ' ' + base,
    'git switch -c ' + shellQuote(branch),
  ]);
}

export function commitCommands({ config, remotes, branch, message, files, changedFiles }) {
  if (files.length === 0) {
    throw new FlowError('no-files', 'There are no files to commit.');
  }
  const changed = new Set(changedFiles);
  const unknown = files.filter((file) => !changed.has(file));
  if (unknown.length > 0) {
    const list = unknown.join(', ');
    throw new FlowError('unknown-file', 'These files have no changes: ' + list, { files: unknown });
  }

  const fork = forkRemote(config, remotes);
  const names = new Set(allowedRemotes(config, remotes).map(({ name }) => name));
  // The last "push -u" sets the upstream of the branch. So the fork comes last.
  names.delete(fork);
  names.add(fork);

  const git = files.some((file) => PATHSPEC_PATTERN.test(file)) ? 'git --literal-pathspecs' : 'git';
  const paths = files.map(shellQuote).join(' ');
  // No "exit" here: it would close the terminal of the person.
  const stop = shellQuote('Stop: switch to the branch ' + branch + ' first.');
  const check = 'test "$(git branch --show-current)" = ' + shellQuote(branch);
  const commands = block([
    check + " || { printf '%s\\n' " + stop + '; false; }',
    git + ' add -- ' + paths,
    // With paths, git leaves other staged changes out of the commit.
    git + ' commit -m ' + shellQuote(message) + ' -- ' + paths,
    ...[...names].map((name) => 'git push -u ' + shellQuote(name) + ' ' + shellQuote(branch)),
  ]);

  const included = new Set(files);
  return { commands, notIncluded: changedFiles.filter((file) => !included.has(file)) };
}

export function tagCommands({ config, remotes, version, sha }) {
  if (!sha) {
    throw new FlowError('no-merge-commit', 'The pull request is not merged. There is nothing to tag.');
  }
  const remote = shellQuote(forkRemote(config, remotes));
  const base = shellQuote(config.branch);
  const tag = 'v' + version;
  const names = new Set(allowedRemotes(config, remotes).map(({ name }) => name));
  return block([
    'git fetch ' + remote,
    'git tag ' + shellQuote(tag) + ' ' + shellQuote(sha),
    ...[...names].map(
      (name) => 'git push ' + shellQuote(name) + ' ' + shellQuote('refs/tags/' + tag),
    ),
    'git switch ' + base,
    'git pull --ff-only ' + remote + ' ' + base,
  ]);
}
