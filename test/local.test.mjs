// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { FlowError } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/http.mjs';
import { createGit, findCredentials, run } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/local.mjs';

let dir;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'local-test-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

// answers: the start of a command line -> result. All other commands exit with 1.
function fakeRun(answers = {}) {
  const calls = [];
  const fake = async (file, args, options = {}) => {
    calls.push({ file, args, options });
    const line = [file, ...args].join(' ');
    const key = Object.keys(answers).find((start) => line.startsWith(start));
    return key ? { code: 0, stdout: '', ...answers[key] } : { code: 1, stdout: '' };
  };
  fake.calls = calls;
  return fake;
}

async function homeFile(name, content = 'x') {
  await mkdir(join(dir, name, '..'), { recursive: true });
  await writeFile(join(dir, name), content);
}

const check = ({ env = {}, answers = {} } = {}) =>
  findCredentials({ env, homeDir: dir, run: fakeRun(answers), repoDir: dir });

describe('findCredentials', () => {
  test('an empty environment gives no blockers and no warnings', async () => {
    assert.deepEqual(await check(), { blockers: [], warnings: [] });
  });

  for (const name of ['NPM_TOKEN', 'NODE_AUTH_TOKEN']) {
    test(`warns about ${name}, without its value`, async () => {
      const result = await check({ env: { [name]: 'npm_secret123' } });
      assert.deepEqual(result.blockers, []);
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], new RegExp(name));
      assert.doesNotMatch(JSON.stringify(result), /npm_secret123/);
    });
  }

  test('warns about an auth token in ~/.npmrc, without its value', async () => {
    for (const line of [
      '//registry.npmjs.org/:_authToken=npm_secret123',
      '//registry.npmjs.org/:_authToken = "npm_secret123"',
      '_auth=npm_secret123',
    ]) {
      await homeFile('.npmrc', `registry=https://registry.npmjs.org/\n${line}\n`);
      const result = await check();
      assert.deepEqual(result.blockers, [], line);
      assert.equal(result.warnings.length, 1, line);
      assert.match(result.warnings[0], /\.npmrc/);
      assert.doesNotMatch(JSON.stringify(result), /npm_secret123/);
    }
  });

  test('accepts an .npmrc without a token', async () => {
    for (const line of [
      'ignore-scripts=true',
      '; //registry.npmjs.org/:_authToken=npm_secret123',
      '# _auth=npm_secret123',
      '//registry.npmjs.org/:_authToken=',
      '//registry.npmjs.org/:_authToken=${NPM_TOKEN}',
    ]) {
      await homeFile('.npmrc', line + '\n');
      assert.deepEqual(await check(), { blockers: [], warnings: [] }, line);
    }
  });

  test('a missing gh is not an error', async () => {
    const result = await check({ answers: { gh: { code: 127 } } });
    assert.deepEqual(result, { blockers: [], warnings: [] });
  });

  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GITHUB_PAT']) {
    test(`blocks ${name}`, async () => {
      const { blockers } = await check({ env: { [name]: 'ghp_secret123' } });
      assert.equal(blockers.length, 1);
      assert.match(blockers[0], new RegExp(name));
    });
  }

  test('blocks a gh login', async () => {
    const { blockers } = await check({ answers: { 'gh auth status': {} } });
    assert.equal(blockers.length, 1);
    assert.match(blockers[0], /gh auth logout/);
  });

  test('asks gh only for its stored login, not for the variables', async () => {
    const fake = fakeRun();
    await findCredentials({ env: { GH_TOKEN: 'a' }, homeDir: dir, run: fake, repoDir: dir });
    const gh = fake.calls.find((call) => call.file === 'gh');
    assert.equal(gh.options.env.GH_TOKEN, '');
    assert.equal(gh.options.env.GITHUB_TOKEN, '');
  });

  for (const name of ['.git-credentials', '.config/git/credentials']) {
    test(`blocks ~/${name}`, async () => {
      await homeFile(name, 'https://u:ghp_secret123@github.com\n');
      const { blockers } = await check();
      assert.equal(blockers.length, 1);
      assert.match(blockers[0], /credentials/);
      assert.doesNotMatch(blockers[0], /ghp_secret123/);
    });
  }

  // The output of "git config -z --get-regexp": key, line break, value, NUL.
  const config = (...entries) => ({
    'git config -z --get-regexp': { stdout: entries.map(([k, v]) => `${k}\n${v}\0`).join('') },
  });

  for (const key of [
    'credential.helper',
    'credential.https://github.com.helper',
    'credential.https://github.com/.helper',
    'credential.https://github.com/HardCodeVibes.helper',
    'credential.https://api.github.com:443.helper',
    'credential.https://gist.github.com.helper',
    'credential.https://*.github.com.helper',
    'credential.github.com.helper',
    'credential.https://.helper',
  ]) {
    test(`blocks a configured ${key}`, async () => {
      const answers = config([key, '!echo password=ghp_secret123']);
      const result = await check({ answers });
      assert.deepEqual(result.blockers, [`A git credential helper is configured: ${key}`]);
      assert.doesNotMatch(JSON.stringify(result), /ghp_secret123/);
    });
  }

  test('accepts helpers and headers for other hosts', async () => {
    const answers = config(
      ['credential.https://gitlab.com.helper', 'store'],
      ['credential.https://github.com.example.org.helper', 'store'],
      ['credential.https://*.example.org.helper', 'store'],
      ['http.https://example.org/github.com.extraheader', 'A: b'],
    );
    assert.deepEqual((await check({ answers })).blockers, []);
  });

  test('a helper without a value counts as configured', async () => {
    const answers = { 'git config -z --get-regexp': { stdout: 'credential.helper\0' } };
    assert.equal((await check({ answers })).blockers.length, 1);
  });

  test('an empty value turns off only the values of the same key before it', async () => {
    const answers = config(
      ['credential.helper', 'store'],
      ['credential.https://github.com.helper', 'store'],
      ['credential.helper', ''],
      ['http.extraheader', 'A: b'],
      ['http.extraheader', ''],
    );
    assert.deepEqual((await check({ answers })).blockers, [
      'A git credential helper is configured: credential.https://github.com.helper',
    ]);
  });

  test('a printed key has no user part', async () => {
    const answers = config([
      'credential.https://me:ghp_secret123@github.com/o.helper',
      'store',
    ]);
    const result = await check({ answers });
    assert.deepEqual(result.blockers, [
      'A git credential helper is configured: credential.https://github.com/o.helper',
    ]);
  });

  for (const name of ['insteadof', 'pushinsteadof']) {
    test(`blocks a token in the base of url.<base>.${name}`, async () => {
      for (const base of [
        'https://x-access-token:ghp_secret123@github.com/',
        'https://ghp_secret123@example.org/',
      ]) {
        const answers = config([`url.${base}.${name}`, 'https://github.com/']);
        const result = await check({ answers });
        assert.equal(result.blockers.length, 1);
        assert.match(result.blockers[0], new RegExp(name, 'i'));
        assert.doesNotMatch(JSON.stringify(result), /ghp_secret123|x-access-token|example\.org/);
      }
    });
  }

  test('accepts a URL rewrite without a secret', async () => {
    const answers = config(['url.ssh://git@github.com/.insteadof', 'https://github.com/']);
    assert.deepEqual((await check({ answers })).blockers, []);
  });

  for (const code of [2, 127, 128]) {
    test(`git config with exit code ${code} is a blocker`, async () => {
      const answers = { 'git config': { code, stdout: 'ghp_secret123' } };
      assert.deepEqual((await check({ answers })).blockers, [
        'The git configuration could not be read.',
      ]);
    });
  }

  test('reads the configuration with real git', async () => {
    const global = join(dir, 'gitconfig');
    await writeFile(
      global,
      [
        '[credential "https://github.com/"]',
        '  helper = store',
        '[credential "https://github.com/HardCodeVibes"]',
        '  helper = store',
        '[http "https://github.com/HardCodeVibes/exceljs"]',
        '  extraHeader = AUTHORIZATION: basic c2VjcmV0',
        '[url "https://me:ghp_secret123@github.com/"]',
        '  pushInsteadOf = https://github.com/',
        '',
      ].join('\n'),
    );
    const withoutGh = (file, args, options) =>
      file === 'gh' ? { code: 1, stdout: '' } : run(file, args, options);
    const env = { GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: '1' };
    const result = await findCredentials({ env, homeDir: dir, run: withoutGh, repoDir: dir });

    assert.equal(result.blockers.length, 4);
    assert.doesNotMatch(JSON.stringify(result), /ghp_secret123|c2VjcmV0/);
  });

  test('blocks a remote URL with user:password', async () => {
    const stdout = [
      'origin\thttps://me:hunter2@github.com/o/r.git (fetch)',
      'origin\thttps://me:hunter2@github.com/o/r.git (push)',
      '',
    ].join('\n');
    const { blockers } = await check({ answers: { 'git remote -v': { stdout } } });
    assert.equal(blockers.length, 1);
    assert.match(blockers[0], /"origin"/);
  });

  test('blocks a token without a password in a remote URL', async () => {
    const stdout = 'fork\thttps://ghp_secret123@github.com/o/r.git (push)\n';
    const { blockers } = await check({ answers: { 'git remote -v': { stdout } } });
    assert.equal(blockers.length, 1);
  });

  test('accepts remote URLs with only a user name', async () => {
    const stdout = [
      'origin\thttps://mkloubert@github.com/o/r.git (fetch)',
      'ssh\tssh://git@github.com/o/r.git (fetch)',
      'scp\tgit@github.com:o/r.git (fetch)',
    ].join('\n');
    assert.deepEqual((await check({ answers: { 'git remote -v': { stdout } } })).blockers, []);
  });

  test('never shows the value', async () => {
    const answers = {
      'git remote -v': {
        stdout: 'origin\thttps://x-access-token:ghp_secret123@github.com/o/r.git (fetch)\n',
      },
    };
    const result = await check({ env: { GH_TOKEN: 'ghp_secret123' }, answers });
    assert.equal(result.blockers.length, 2);
    assert.doesNotMatch(JSON.stringify(result), /ghp_secret123/);
  });

  test('SSH_AUTH_SOCK gives a warning and no blocker', async () => {
    const result = await check({ env: { SSH_AUTH_SOCK: '/tmp/agent.sock' } });
    assert.deepEqual(result.blockers, []);
    assert.equal(result.warnings.length, 1);
  });

  for (const names of [['id_ed25519'], ['work', 'work.pub'], ['server.pem']]) {
    test(`a private key ${names[0]} gives a warning and no blocker`, async () => {
      for (const name of names) await homeFile(`.ssh/${name}`);
      const result = await check();
      assert.deepEqual(result.blockers, []);
      assert.equal(result.warnings.length, 1);
    });
  }

  test('public keys and other SSH files give no warning', async () => {
    for (const name of ['known_hosts', 'config', 'id_ed25519.pub']) await homeFile(`.ssh/${name}`);
    assert.deepEqual((await check()).warnings, []);
  });

  for (const host of ['github.com', 'api.github.com']) {
    test(`blocks ~/.netrc with a machine entry for ${host}`, async () => {
      await homeFile('.netrc', `machine ${host}\n  login me\n  password ghp_secret123\n`);
      const result = await check();
      assert.equal(result.blockers.length, 1);
      assert.match(result.blockers[0], /\.netrc/);
      assert.doesNotMatch(JSON.stringify(result), /ghp_secret123|login me|password/);
    });
  }

  test('accepts ~/.netrc without an entry for GitHub', async () => {
    const content = [
      '# machine github.com login me password old',
      'machine example.com login me password x',
      'machine github.com.example.org login me password x',
      'machine gist.mygithub.com login me password x',
    ].join('\n');
    await homeFile('.netrc', content);
    assert.deepEqual((await check()).blockers, []);
  });

  for (const key of [
    'http.extraheader',
    'http.https://github.com/.extraheader',
    'http.https://github.com.extraheader',
    'http.https://github.com/HardCodeVibes/exceljs.extraheader',
  ]) {
    test(`blocks a configured ${key}`, async () => {
      const result = await check({ answers: config([key, 'AUTHORIZATION: basic c2VjcmV0']) });
      assert.deepEqual(result.blockers, [`An extra HTTP header is configured in git: ${key}`]);
      assert.doesNotMatch(JSON.stringify(result), /c2VjcmV0|basic|AUTHORIZATION/);
    });
  }

  const hosts = 'github.com:\n    user: someone\n    oauth_token: gho_secret123\n';
  for (const [name, path, variables] of [
    ['~/.config/gh', '.config/gh/hosts.yml', () => ({})],
    ['$XDG_CONFIG_HOME/gh', 'xdg/gh/hosts.yml', () => ({ XDG_CONFIG_HOME: join(dir, 'xdg') })],
    ['$GH_CONFIG_DIR', 'ghdir/hosts.yml', () => ({ GH_CONFIG_DIR: join(dir, 'ghdir') })],
  ]) {
    test(`blocks a token in hosts.yml in ${name}, also when gh fails`, async () => {
      await homeFile(path, hosts);
      const result = await check({ env: variables() });
      assert.equal(result.blockers.length, 1);
      assert.match(result.blockers[0], /gh auth logout/);
      assert.doesNotMatch(JSON.stringify(result), /gho_secret123|someone|oauth_token/);
    });
  }

  for (const [name, content] of [
    ['a github.com entry with a token', hosts],
    ['a github.com entry without a token', 'github.com:\n    user: someone\n'],
    ['a token for another host', 'ghe.example.org:\n    oauth_token: gho_secret123\n'],
  ]) {
    test(`with ${name} it does not call gh`, async () => {
      await homeFile('.config/gh/hosts.yml', content);
      const fake = fakeRun({ 'gh auth status': {} });
      const result = await findCredentials({ env: {}, homeDir: dir, run: fake, repoDir: dir });
      assert.equal(result.blockers.length, 1);
      assert.match(result.blockers[0], /gh auth logout/);
      assert.equal(fake.calls.filter((call) => call.file === 'gh').length, 0);
    });
  }

  test('accepts hosts.yml without github.com and without a token', async () => {
    await homeFile('.config/gh/hosts.yml', 'ghe.example.org:\n    user: someone\n');
    assert.deepEqual((await check()).blockers, []);
  });

  test('GIT_ASKPASS gives a warning and no blocker', async () => {
    const result = await check({ env: { GIT_ASKPASS: '/secret/path/askpass.sh' } });
    assert.deepEqual(result.blockers, []);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /GIT_ASKPASS/);
    assert.doesNotMatch(result.warnings[0], /secret/);
  });

  test('uses only reading git commands, in the repository from config.json', async () => {
    const fake = fakeRun();
    await findCredentials({ env: {}, homeDir: dir, run: fake, repoDir: dir });
    const gitCalls = fake.calls.filter((call) => call.file === 'git');
    assert.ok(gitCalls.length > 0);
    for (const { file, args, options } of gitCalls) {
      assert.match([file, ...args].join(' '), /^git (remote -v|config -z --get-regexp )/);
      assert.equal(options.cwd, dir);
    }
  });
});

describe('createGit', () => {
  const gitWith = (answers) => createGit({ run: fakeRun(answers), repoDir: dir });

  test('remotes have no credentials in the URL', async () => {
    const stdout = [
      'origin\thttps://me:ghp_secret123@github.com/o/r.git (fetch)',
      'origin\thttps://me:ghp_secret123@github.com/o/r.git (push)',
      'up\tgit@github.com:exceljs/exceljs.git (fetch)',
      'up\tssh://git:hunter2@example.com/x.git (push)',
      '',
    ].join('\n');
    assert.deepEqual(await gitWith({ 'git remote -v': { stdout } }).remotes(), [
      { name: 'origin', url: 'https://github.com/o/r.git' },
      { name: 'up', url: 'git@github.com:exceljs/exceljs.git' },
      { name: 'up', url: 'ssh://git@example.com/x.git' },
    ]);
  });

  test('currentBranch is null without a branch', async () => {
    const on = (name) => gitWith({ 'git rev-parse --abbrev-ref HEAD': { stdout: `${name}\n` } });
    assert.equal(await on('hcv-main').currentBranch(), 'hcv-main');
    assert.equal(await on('HEAD').currentBranch(), null);
  });

  test('localBranches and localHead', async () => {
    const git = gitWith({
      'git branch --list': { stdout: 'refs/heads/hcv-main\nrefs/heads/fix/14-a\n' },
      'git rev-parse --verify --quiet refs/heads/hcv-main': { stdout: 'abc123\n' },
    });
    assert.deepEqual(await git.localBranches(), ['hcv-main', 'fix/14-a']);
    assert.equal(await git.localHead('hcv-main'), 'abc123');
    assert.equal(await git.localHead('nope'), null);
  });

  test('remoteRefs asks no credential helper, and the ^{} entry wins', async () => {
    const stdout = [
      'aaa\trefs/heads/hcv-main',
      'ccc\trefs/tags/v1.0.0^{}',
      'bbb\trefs/tags/v1.0.0',
      'ddd\trefs/tags/v1.0.1',
      'eee\trefs/tags/v1.0.1^{}',
      '',
    ].join('\n');
    const fake = fakeRun({ 'git -c credential.helper= ls-remote': { stdout } });
    const refs = await createGit({ run: fake, repoDir: dir }).remoteRefs('o/r');

    assert.deepEqual(
      [...refs],
      [
        ['refs/heads/hcv-main', 'aaa'],
        ['refs/tags/v1.0.0', 'ccc'],
        ['refs/tags/v1.0.1', 'eee'],
      ],
    );
    const [{ args, options }] = fake.calls;
    assert.deepEqual(args, [
      '-c',
      'credential.helper=',
      'ls-remote',
      'https://github.com/o/r.git',
    ]);
    assert.equal(options.env.GIT_TERMINAL_PROMPT, '0');
    assert.equal(options.env.GIT_ASKPASS, '');
  });

  test('a failed git command is a FlowError without the output', async () => {
    const git = gitWith({ 'git remote -v': { code: 128, stdout: 'ghp_secret123' } });
    await assert.rejects(git.remotes(), (error) => {
      assert.ok(error instanceof FlowError);
      assert.equal(error.code, 'git');
      assert.doesNotMatch(error.message + JSON.stringify(error.details), /ghp_secret123/);
      return true;
    });
  });

  test('changedFiles returns new, changed and renamed files', async () => {
    const env = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
    const git = async (...args) => {
      const all = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args];
      const { code } = await run('git', all, { cwd: dir, env });
      assert.equal(code, 0, args.join(' '));
    };
    await git('init', '--quiet', '-b', 'main');
    await writeFile(join(dir, 'changed file.txt'), 'one\n');
    await writeFile(join(dir, 'old name.txt'), 'a long enough line to find the rename\n');
    await writeFile(join(dir, 'same.txt'), 'same\n');
    await git('add', '.');
    await git('commit', '--quiet', '-m', 'start');

    await writeFile(join(dir, 'changed file.txt'), 'two\n');
    await git('mv', 'old name.txt', 'new name.txt');
    await mkdir(join(dir, 'new dir'));
    await writeFile(join(dir, 'new dir', 'ü file.txt'), 'new\n');

    const files = await createGit({ run, repoDir: dir }).changedFiles();
    assert.deepEqual(files.sort(), ['changed file.txt', 'new dir/ü file.txt', 'new name.txt']);
  });
});

describe('run', () => {
  test('gives the exit code and stdout, without a shell', async () => {
    const result = await run(process.execPath, ['-e', 'console.log("$HOME"); process.exit(3)']);
    assert.deepEqual(result, { code: 3, stdout: '$HOME\n' });
  });

  test('a stopped program does not give code 1', async () => {
    const script = 'process.kill(process.pid, "SIGKILL")';
    assert.equal((await run(process.execPath, ['-e', script])).code, 128);
  });

  test('a missing program gives code 127', async () => {
    assert.equal((await run('no-such-program-here', [])).code, 127);
  });

  test('adds env to the environment of the process', async () => {
    const script = 'process.stdout.write(process.env.A + String(Boolean(process.env.PATH)))';
    const result = await run(process.execPath, ['-e', script], { env: { A: 'x' } });
    assert.equal(result.stdout, 'xtrue');
  });
});
