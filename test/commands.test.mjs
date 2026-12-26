// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import {
  branchCommands,
  branchName,
  commitCommands,
  shellQuote,
  tagCommands,
} from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/commands.mjs';
import { createGit, run } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/local.mjs';

const config = { upstream: 'exceljs/exceljs', fork: 'HardCodeVibes/exceljs', branch: 'hcv-main' };
const forkRemote = { name: 'origin', url: 'git@github.com:HardCodeVibes/exceljs.git' };
const upstreamRemote = { name: 'upstream', url: 'https://github.com/exceljs/exceljs.git' };
const remotes = [forkRemote, upstreamRemote];
const SHELLS = ['sh', 'bash', 'zsh'].filter((shell) => {
  try {
    execFileSync(shell, ['-c', ':']);
    return true;
  } catch {
    return false;
  }
});
const HOSTILE = [
  "it's",
  '$(id)',
  '${HOME}',
  '`id`',
  '"double"',
  'two\nlines\n',
  '\\n \\',
  '!! *?[a] ~ # ; & | 🙂 ä',
  '',
].join(' ');

const lines = (block) => block.split(' && \\\n');
const commit = (extra) =>
  commitCommands({
    config,
    remotes,
    branch: 'fix/14-x',
    message: 'Fix it',
    files: ['a.js'],
    changedFiles: ['a.js'],
    ...extra,
  });
const hasCode = (code) => (error) => error.name === 'FlowError' && error.code === code;

describe('branchName', () => {
  test('removes a leading [...] and makes a slug', () => {
    assert.equal(
      branchName(14, '[BUG] U+FFFE or U+FFFF in a string'),
      'fix/14-u-fffe-or-u-ffff-in-a-string',
    );
  });

  test('cuts the slug at 40 characters and leaves no "-" at the end', () => {
    assert.equal(branchName(14, 'a'.repeat(50)), 'fix/14-' + 'a'.repeat(40));
    assert.equal(branchName(14, 'a'.repeat(39) + ' bc'), 'fix/14-' + 'a'.repeat(39));
  });

  test('uses "issue" for a title without ASCII letters or digits', () => {
    for (const title of ['数式が壊れる 🙂', '[BUG]', '']) {
      assert.equal(branchName(14, title), 'fix/14-issue');
    }
  });

  test('a hostile title gives a valid branch name', () => {
    const name = branchName(14, HOSTILE + ' ../x..y.lock @{1}');
    assert.match(name, /^fix\/14-[a-z0-9]+(-[a-z0-9]+)*$/);
    execFileSync('git', ['check-ref-format', '--branch', name]);
  });
});

describe('shellQuote', () => {
  for (const shell of SHELLS) {
    test(shell + ' prints exactly the input', () => {
      const out = execFileSync(shell, ['-c', 'printf %s ' + shellQuote(HOSTILE)]);
      assert.equal(out.toString(), HOSTILE);
    });
  }
});

describe('branchCommands', () => {
  test('updates hcv-main and creates the branch', () => {
    assert.deepEqual(lines(branchCommands({ config, remotes, branch: 'fix/14-x' })), [
      "git fetch 'origin'",
      "git switch 'hcv-main'",
      "git pull --ff-only 'origin' 'hcv-main'",
      "git switch -c 'fix/14-x'",
    ]);
  });

  test('finds the remote of the fork in every URL form', () => {
    for (const url of [
      'https://github.com/HardCodeVibes/exceljs',
      'https://github.com/hardcodevibes/ExcelJS.git/',
      'ssh://git@github.com/HardCodeVibes/exceljs.git',
      'ssh://git@ssh.github.com:443/HardCodeVibes/exceljs',
      'git@github.com:hardcodevibes/exceljs',
    ]) {
      const block = branchCommands({
        config,
        remotes: [upstreamRemote, { name: 'mine', url }],
        branch: 'b',
      });
      assert.equal(lines(block)[0], "git fetch 'mine'", url);
    }
  });

  test('prefers github.com over a mirror with the same owner and name', () => {
    const mirror = { name: 'mirror', url: 'git@gitlab.com:HardCodeVibes/exceljs.git' };
    const block = branchCommands({ config, remotes: [mirror, forkRemote], branch: 'b' });
    assert.equal(lines(block)[0], "git fetch 'origin'");
  });

  test('no remote for the fork is an error', () => {
    for (const list of [
      [],
      [upstreamRemote],
      [{ name: 'o', url: 'https://github.com/HardCodeVibes/exceljs-other' }],
      [forkRemote, { name: 'origin', url: upstreamRemote.url }],
    ]) {
      assert.throws(
        () => branchCommands({ config, remotes: list, branch: 'b' }),
        hasCode('no-fork-remote'),
      );
    }
  });
});

describe('commitCommands', () => {
  test('adds and commits exactly the files and pushes to the fork', () => {
    const { commands, notIncluded } = commit({
      files: ['a.js', 'b c.js'],
      changedFiles: ['a.js', 'other.js', 'b c.js'],
    });
    assert.deepEqual(lines(commands), [
      `test "$(git branch --show-current)" = 'fix/14-x' || { printf '%s\\n' 'Stop: switch to the branch fix/14-x first.'; false; }`,
      "git add -- 'a.js' 'b c.js'",
      "git commit -m 'Fix it' -- 'a.js' 'b c.js'",
      "git push -u 'origin' 'fix/14-x'",
    ]);
    assert.deepEqual(notIncluded, ['other.js']);
  });

  test('never pushes to the original repository', () => {
    for (const url of [
      'https://github.com/exceljs/exceljs',
      'https://github.com/ExcelJS/ExcelJS.git',
      'ssh://git@github.com:22/exceljs/exceljs.git/',
      'git@github.com:exceljs/exceljs',
      'git@my-alias:exceljs/exceljs.git',
    ]) {
      const { commands } = commit({ remotes: [forkRemote, { name: 'bad', url }] });
      assert.ok(!commands.includes("'bad'"), url);
      assert.ok(commands.includes("git push -u 'origin'"), url);
    }
  });

  test('pushes once per name, leaves a mixed name out, and the fork comes last', () => {
    const { commands } = commit({
      remotes: [
        forkRemote,
        { name: 'origin', url: 'https://github.com/HardCodeVibes/exceljs' },
        { name: 'mixed', url: forkRemote.url },
        { name: 'mixed', url: upstreamRemote.url },
        { name: 'backup', url: 'git@example.com:me/copy.git' },
      ],
    });
    assert.deepEqual(lines(commands).slice(3), [
      "git push -u 'backup' 'fix/14-x'",
      "git push -u 'origin' 'fix/14-x'",
    ]);
  });

  test('rejects a file that is not changed, and an empty list', () => {
    assert.throws(() => commit({ files: ['a.js', 'x.js'] }), hasCode('unknown-file'));
    assert.throws(() => commit({ files: [] }), hasCode('no-files'));
  });

  test('turns off git patterns for a file name that looks like one', () => {
    const { commands } = commit({ files: ['a[1].js'], changedFiles: ['a[1].js'] });
    assert.match(lines(commands)[1], /^git --literal-pathspecs add -- /);
    assert.match(lines(commands)[2], /^git --literal-pathspecs commit /);
  });
});

describe('tagCommands', () => {
  test('tags the merge commit and pushes only this tag', () => {
    const block = tagCommands({ config, remotes, version: '5.0.5', sha: 'abc123' });
    assert.deepEqual(lines(block), [
      "git fetch 'origin'",
      "git tag 'v5.0.5' 'abc123'",
      "git push 'origin' 'refs/tags/v5.0.5'",
      "git switch 'hcv-main'",
      "git pull --ff-only 'origin' 'hcv-main'",
    ]);
    assert.doesNotMatch(block, /--tags|--force|upstream/);
  });

  test('no merge commit is an error', () => {
    assert.throws(
      () => tagCommands({ config, remotes, version: '5.0.5', sha: null }),
      hasCode('no-merge-commit'),
    );
  });
});

describe('the blocks in a real repository', () => {
  let root;
  let env;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'commands-test-'));
    env = {
      PATH: process.env.PATH,
      HOME: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    };
  });
  after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  for (const shell of SHELLS) {
    test(shell + ' runs branch, commit and tag blocks', async () => {
      const dir = join(root, shell, 'work');
      const bare = join(root, shell, 'fork.git');
      await mkdir(dir, { recursive: true });
      const git = (...args) => execFileSync('git', args, { cwd: dir, env }).toString();
      const sh = (block) => execFileSync(shell, ['-c', block], { cwd: dir, env, stdio: 'pipe' });
      const put = (name, text) => writeFile(join(dir, name), text);

      git('init', '-q', '--bare', bare);
      git('init', '-q', '-b', 'hcv-main');
      git('remote', 'add', 'origin', bare);
      for (const name of ['changed.js', 'deleted.js', 'staged.js', 'x1.js']) await put(name, 'old');
      git('add', '.');
      git('commit', '-q', '-m', 'start');
      git('push', '-q', 'origin', 'hcv-main');

      sh(branchCommands({ config, remotes, branch: 'fix/14-x' }));

      const odd = "-new 'file' $(touch pwned) `touch pwned2`.js";
      await put('changed.js', 'new');
      await rm(join(dir, 'deleted.js'));
      await put('staged.js', 'new');
      git('add', 'staged.js');
      await put('x1.js', 'new');
      await put('x[1].js', 'new');
      await put(odd, 'new');

      const files = ['changed.js', 'deleted.js', 'x[1].js', odd];
      const changedFiles = await createGit({ run, repoDir: dir }).changedFiles();
      const message = "Fix it's $(touch pwned) \"now\"\n\nRefs #14";
      const { commands, notIncluded } = commit({ message, files, changedFiles });
      sh(commands);

      const committed = git('show', '--name-only', '--no-renames', '--format=', '-z', 'HEAD');
      assert.deepEqual(committed.split('\0').filter(Boolean).sort(), [...files].sort());
      assert.deepEqual(notIncluded.sort(), ['staged.js', 'x1.js']);
      assert.equal(git('status', '--porcelain'), 'M  staged.js\n M x1.js\n');
      assert.equal(git('log', '-1', '--format=%B').trimEnd(), message);
      assert.equal(git('ls-remote', bare, 'refs/heads/fix/14-x').split('\t')[0], git('rev-parse', 'HEAD').trim());
      assert.ok(!existsSync(join(dir, 'pwned')) && !existsSync(join(dir, 'pwned2')));

      const sha = git('rev-parse', 'HEAD').trim();
      sh(tagCommands({ config, remotes, version: '5.0.5', sha }));
      assert.equal(git('ls-remote', bare, 'refs/tags/v5.0.5').split('\t')[0], sha);
      assert.equal(git('branch', '--show-current').trim(), 'hcv-main');
    });
  }

  for (const shell of SHELLS) {
    test(shell + ' stops the commit block on the wrong branch', async () => {
      const dir = join(root, shell + '-wrong', 'work');
      const bare = join(root, shell + '-wrong', 'fork.git');
      await mkdir(dir, { recursive: true });
      const git = (...args) => execFileSync('git', args, { cwd: dir, env }).toString();

      git('init', '-q', '--bare', bare);
      git('init', '-q', '-b', 'hcv-main');
      git('remote', 'add', 'origin', bare);
      await writeFile(join(dir, 'a.js'), 'old');
      git('add', '.');
      git('commit', '-q', '-m', 'start');
      await writeFile(join(dir, 'a.js'), 'new');
      const head = git('rev-parse', 'HEAD');

      const branch = "fix/14-it's-$(touch${IFS}pwned)";
      git('branch', branch);
      for (const detach of [false, true]) {
        if (detach) git('switch', '-q', '--detach');
        const { commands } = commit({ branch });
        assert.throws(
          () => execFileSync(shell, ['-c', commands], { cwd: dir, env, stdio: 'pipe' }),
          (error) => error.stdout.toString() === 'Stop: switch to the branch ' + branch + ' first.\n',
        );
      }
      assert.equal(git('status', '--porcelain'), ' M a.js\n');
      assert.equal(git('rev-parse', 'HEAD'), head);
      assert.equal(git('ls-remote', bare), '');
      assert.ok(!existsSync(join(dir, 'pwned')));
    });
  }

  test('a failed command stops the block', () => {
    const block = ['false', 'echo no'].join(' && \\\n');
    assert.throws(() => execFileSync('sh', ['-c', block], { stdio: 'pipe' }));
  });
});
