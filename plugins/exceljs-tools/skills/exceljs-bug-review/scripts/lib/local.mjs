// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Checks for credentials on this computer, and git commands that only read.
// No result and no message contains the value of a credential.

import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { FlowError } from './http.mjs';

const TOKEN_VARIABLES = ['GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_PAT'];
const NPM_VARIABLES = ['NPM_TOKEN', 'NODE_AUTH_TOKEN'];
// A comment, an empty value or a reference such as ${NPM_TOKEN} is no token.
const NPMRC_TOKEN = /^(?!\s*[#;])[^=\n]*(?<![a-z])_auth(?:token)?[ \t]*=[ \t]*["']?(?!\$\{)[^\s"']/im;
const GITHUB_HOSTS = ['github.com', 'api.github.com', 'gist.github.com'];
// The git settings that can send a credential. Git prints section and name in lower case.
const CONFIG_PATTERN =
  '^(credential\\.(.*\\.)?helper|http\\.(.*\\.)?extraheader|url\\..*\\.(insteadof|pushinsteadof))$';
// section.name or section.url.name
const CONFIG_KEY = /^([^.]+)\.(?:(.*)\.)?([^.]+)$/s;
// [scheme://][user@]host
const URL_PARTS = /^([a-z][a-z0-9+.-]*:\/\/)?(?:[^/?#]*@)?([^/?#]*)/i;
const URL_USER_PART = /^([a-z][a-z0-9+.-]*:\/\/)?[^/?#]*@/i;
// A line that is a comment does not count.
const NETRC_GITHUB = /^(?!\s*#).*?(?<!\S)machine\s+(api\.)?github\.com(?!\S)/im;
const TOKEN_PATTERN = /^(gh[pousr]_|github_pat_|glpat-)|^[0-9a-f]{40}$/i;
// scheme://userinfo@rest
const URL_WITH_USER = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)@(.*)$/i;

// Runs a program without a shell. env is added to the environment of this process.
export function run(file, args, { cwd, env } = {}) {
  const options = {
    cwd,
    env: { ...process.env, ...env },
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
  };
  return new Promise((resolve) => {
    execFile(file, args, options, (error, stdout) => {
      // 128: the program did not end by itself, for example after the timeout.
      let code = 0;
      if (error?.code === 'ENOENT') code = 127;
      else if (error) code = typeof error.code === 'number' ? error.code : 128;
      resolve({ code, stdout });
    });
  });
}

function configuredRepoDir() {
  return JSON.parse(readFileSync(new URL('../../config.json', import.meta.url), 'utf8')).repoDir;
}

function parseRemotes(stdout) {
  return stdout
    .split('\n')
    .map((line) => /^([^\t]+)\t(.*) \((?:fetch|push)\)/.exec(line))
    .filter(Boolean)
    .map(([, name, url]) => ({ name, url }));
}

function hasSecret(url) {
  const userInfo = URL_WITH_USER.exec(url)?.[2];
  if (userInfo === undefined) return false;
  const [user, ...password] = userInfo.split(':');
  return password.join(':') !== '' || TOKEN_PATTERN.test(user);
}

// HTTP URLs lose the whole user part. Other URLs keep the user name, for example "git".
function withoutSecret(url) {
  const match = URL_WITH_USER.exec(url);
  if (!match) return url;
  const [, scheme, userInfo, rest] = match;
  if (/^https?:/i.test(scheme)) return scheme + rest;
  return `${scheme}${userInfo.split(':')[0]}@${rest}`;
}

async function hasContent(path) {
  try {
    return (await stat(path)).size > 0;
  } catch {
    return false;
  }
}

// The text stays in this module. No result contains a part of it.
async function contentOf(path) {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return '';
  }
}

// Looks at the file names only. It never reads a key.
async function hasPrivateKey(sshDir) {
  let names;
  try {
    names = await readdir(sshDir);
  } catch {
    return false;
  }
  return names.some(
    (name) =>
      !name.endsWith('.pub') &&
      (name.startsWith('id_') || name.endsWith('.pem') || names.includes(`${name}.pub`)),
  );
}

// True if a key with this URL can apply to GitHub. A part that the URL does not
// name matches everything.
function isForGitHub(url) {
  const host = URL_PARTS.exec(url)[2].replace(/:\d*$/, '').toLowerCase();
  if (host === '') return true;
  const labels = host.split('.');
  return GITHUB_HOSTS.some((githubHost) => {
    const wanted = githubHost.split('.');
    return (
      wanted.length === labels.length &&
      labels.every((label, i) => label === '*' || label === wanted[i])
    );
  });
}

// Gives the blockers in the output of "git config -z --get-regexp".
function configBlockers(stdout) {
  const active = new Map();
  const rewrites = new Set();
  for (const entry of stdout.split('\0').filter(Boolean)) {
    // A key without a value has no line break.
    const end = entry.indexOf('\n');
    const key = end < 0 ? entry : entry.slice(0, end);
    const [, section, url, name] = CONFIG_KEY.exec(key);
    if (section === 'url') {
      if (hasSecret(url ?? '')) rewrites.add(name);
    } else if (url === undefined || isForGitHub(url)) {
      // An empty value turns off the values of this key before it.
      active.set(key, end < 0 || end < entry.length - 1);
    }
  }

  const blockers = [];
  for (const [key, isActive] of active) {
    if (!isActive) continue;
    const [, section, url, name] = CONFIG_KEY.exec(key);
    const shown = [section, url?.replace(URL_USER_PART, '$1'), name].filter(Boolean).join('.');
    const label =
      section === 'credential'
        ? 'A git credential helper is configured'
        : 'An extra HTTP header is configured in git';
    blockers.push(`${label}: ${shown}`);
  }
  // The base is not printed. It contains the secret.
  for (const name of rewrites) {
    blockers.push(`A git rule url.<base>.${name} has a password or token in its base.`);
  }
  return blockers;
}

export async function findCredentials({ env, homeDir, run, repoDir = configuredRepoDir() }) {
  const blockers = [];
  const warnings = [];
  const cwd = existsSync(repoDir) ? repoDir : undefined;

  for (const name of TOKEN_VARIABLES) {
    if (env[name]) blockers.push(`The environment variable ${name} is set. Remove it.`);
  }

  const configDir = env.XDG_CONFIG_HOME || join(homeDir, '.config');
  // gh sends a stored token to GitHub. So it only runs if the file shows no login.
  const hosts = await contentOf(join(env.GH_CONFIG_DIR || join(configDir, 'gh'), 'hosts.yml'));
  let loggedIn = /^["']?github\.com["']?\s*:/m.test(hosts) || hosts.includes('oauth_token');
  if (!loggedIn) {
    // Without the variables, gh only reports a login that it has stored.
    const gh = await run('gh', ['auth', 'status'], {
      cwd,
      env: { ...env, GH_TOKEN: '', GITHUB_TOKEN: '' },
    });
    loggedIn = gh.code === 0;
  }
  if (loggedIn) blockers.push('The GitHub CLI (gh) is logged in. Run: gh auth logout');

  for (const path of [join(homeDir, '.git-credentials'), join(configDir, 'git', 'credentials')]) {
    if (await hasContent(path)) blockers.push(`The file ${path} stores git credentials.`);
  }

  const netrc = join(homeDir, '.netrc');
  if (NETRC_GITHUB.test(await contentOf(netrc))) {
    blockers.push(`The file ${netrc} has a login for GitHub.`);
  }

  const config = await run('git', ['config', '-z', '--get-regexp', CONFIG_PATTERN], { cwd, env });
  // Code 1 means "not set". After another error, a helper could still be active.
  if (config.code === 0) blockers.push(...configBlockers(config.stdout));
  else if (config.code !== 1) blockers.push('The git configuration could not be read.');

  const remotes = await run('git', ['remote', '-v'], { cwd, env });
  if (remotes.code === 0) {
    const unsafe = parseRemotes(remotes.stdout).filter((remote) => hasSecret(remote.url));
    for (const name of new Set(unsafe.map((remote) => remote.name))) {
      blockers.push(`The URL of the git remote "${name}" contains a password or token.`);
    }
  }

  // The skill never publishes to npm, so these are no blockers.
  for (const name of NPM_VARIABLES) {
    if (env[name]) warnings.push(`The environment variable ${name} is set. Programs here can use it for npm.`);
  }
  const npmrc = join(homeDir, '.npmrc');
  if (NPMRC_TOKEN.test(await contentOf(npmrc))) {
    warnings.push(`The file ${npmrc} has a login for npm. Programs here can use it.`);
  }

  if (env.SSH_AUTH_SOCK) {
    warnings.push('An SSH agent is available (SSH_AUTH_SOCK). Programs here can use its keys.');
  }
  if (env.GIT_ASKPASS) {
    warnings.push('GIT_ASKPASS is set. Git can get a password or token from that program.');
  }
  const sshDir = join(homeDir, '.ssh');
  if (await hasPrivateKey(sshDir)) warnings.push(`There is a private SSH key in ${sshDir}.`);

  return { blockers, warnings };
}

export function createGit({ run, repoDir }) {
  // GIT_OPTIONAL_LOCKS=0: "git status" must not write the index.
  const call = (args, env) =>
    run('git', args, { cwd: repoDir, env: { GIT_OPTIONAL_LOCKS: '0', ...env } });

  async function read(args, env) {
    const { code, stdout } = await call(args, env);
    if (code !== 0) {
      // The output is left out. It can contain a URL with a token.
      const command = `git ${args.join(' ')}`;
      throw new FlowError('git', `"${command}" failed with code ${code}.`, { command, code });
    }
    return stdout;
  }

  return {
    // URLs come without passwords and tokens. A remote with different fetch and
    // push URLs has one entry for each URL.
    async remotes() {
      const remotes = parseRemotes(await read(['remote', '-v']));
      const unique = new Map(
        remotes.map(({ name, url }) => {
          const remote = { name, url: withoutSecret(url) };
          return [JSON.stringify(remote), remote];
        }),
      );
      return [...unique.values()];
    },

    // null if HEAD is not on a branch.
    async currentBranch() {
      const name = (await read(['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
      return name === 'HEAD' ? null : name;
    },

    // Paths are relative to the repository root. A renamed file has its new path.
    async changedFiles() {
      const args = ['status', '--porcelain=v1', '-z', '--untracked-files=all'];
      const entries = (await read(args)).split('\0');
      const files = [];
      for (let i = 0; i < entries.length; i++) {
        if (!entries[i]) continue;
        files.push(entries[i].slice(3));
        // The old path of a rename or copy is the next entry.
        if (/[RC]/.test(entries[i].slice(0, 2))) i++;
      }
      return files;
    },

    async localBranches() {
      const stdout = await read(['branch', '--list', '--format=%(refname)']);
      return stdout
        .split('\n')
        .filter((ref) => ref.startsWith('refs/heads/'))
        .map((ref) => ref.slice('refs/heads/'.length));
    },

    // null if the branch does not exist.
    async localHead(branch) {
      const { code, stdout } = await call([
        'rev-parse',
        '--verify',
        '--quiet',
        `refs/heads/${branch}`,
      ]);
      return code === 0 ? stdout.trim() : null;
    },

    async remoteRefs(repo) {
      const url = `https://github.com/${repo}.git`;
      // The repository is public: git must not use or ask for a credential.
      const stdout = await read(['-c', 'credential.helper=', 'ls-remote', url], {
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: '',
      });
      const refs = new Map();
      const peeled = new Set();
      for (const line of stdout.split('\n').filter(Boolean)) {
        const [sha, name] = line.split('\t');
        // For an annotated tag, "name^{}" is the commit. It wins over the tag object.
        const ref = name.replace(/\^\{\}$/, '');
        if (ref !== name) peeled.add(ref);
        else if (peeled.has(ref)) continue;
        refs.set(ref, sha);
      }
      return refs;
    },
  };
}
