// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { main } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/posts.mjs';
import { loadConfig, PostsError, run as runProgram } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/base.mjs';
import { PATCHES, patchText, prepareCopy, recordScenes, sheetPictures } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/recorder.mjs';
import { findPrograms, makeSheet } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/tools.mjs';

const TAG = 'v1.5.0';
const RECORD = 'scripts/demos/lib/record.ts';
const STAGE = 'scripts/demos/lib/stage.ts';

const code = (expected) => (error) => error instanceof PostsError && error.code === expected;

const readFixture = (name) =>
  readFile(new URL(`fixtures/recorder/${name}.txt`, import.meta.url), 'utf8');
const ORIGINALS = { [RECORD]: await readFixture('record.ts'), [STAGE]: await readFixture('stage.ts') };

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

async function writeFiles(folder, files) {
  for (const [name, content] of Object.entries(files)) {
    await mkdir(dirname(join(folder, name)), { recursive: true });
    await writeFile(join(folder, name), content);
  }
}

// The small part of AI ToolBelt that the script looks at.
const REPO_FILES = {
  ...ORIGINALS,
  'scripts/demos/scenes/api-agent.ts': 'one',
  'scripts/demos/scenes/boards.ts': 'two',
  'scripts/demos/fixtures/api/shop.yaml': 'shop',
  'scripts/demos/fake/docker.ts': 'docker',
};
const TOOL_FILES = {
  'vscode-server/bin/code-server': '',
  'browsers/chromium/chrome-headless-shell': '',
  'system/ready': '/libs/one:/libs/two',
  'system/usr/bin/ffmpeg': '',
  'system/usr/bin/ffprobe': '',
  'system/usr/bin/gifsicle': '',
  'system/usr/share/fonts/opentype/inter/Inter-Regular.otf': '',
};

// Temporary folders, and a run that starts nothing. answers can change the result of one step.
async function createContext() {
  const [cacheDir, demosDir] = [await tempDir(), await tempDir()];
  const config = { ...(await loadConfig()), cacheDir, demosDir };
  await writeFiles(demosDir, TOOL_FILES);
  const calls = [];
  const answers = {};
  const steps = {
    git: async (args) => (args[0] === 'show' ? ORIGINALS[args[1].slice(TAG.length + 1)] : ''),
    tar: (args) => writeFiles(args[args.indexOf('-C') + 1], REPO_FILES),
    npm: async () => {},
    esbuild: async () => {},
    montage: async (args) => {
      if (args.length > 1) await writeFile(args.at(-1), 'sheet');
    },
    scene: async (args, { env }) => {
      const id = args.at(-1);
      const file = join(env.POSTS_OUT, id, 'frames', '00000.jpg');
      const recording = {
        window: { width: 960, height: 540 },
        end: 2500,
        cuts: [],
        frames: [{ file, at: 10 }],
        events: [],
      };
      await writeFiles(join(env.POSTS_OUT, id), {
        // The recorder writes this file only for a scene with an agent.
        ...(id === 'api-agent' && { 'docker.json': '{}' }),
        'frames/00000.jpg': 'picture',
        'raw.json': JSON.stringify(recording),
      });
    },
  };
  const nameOf = (file, args) => {
    if (file !== process.execPath) return file;
    return args.includes('esbuild.mjs') ? 'esbuild' : 'scene';
  };
  const run = async (file, args, options = {}) => {
    const name = nameOf(file, args);
    calls.push({ name, args, cwd: options.cwd });
    if (answers[name]) return answers[name](args, options);
    const stdout = (await steps[name](args, options)) ?? '';
    return { code: 0, stdout, stderr: '' };
  };
  const names = () => calls.map((call) => call.name);
  return { run, config, calls, answers, names, tag: TAG };
}

describe('patchText', () => {
  test('changes a text once and inserts it as it is', () => {
    const patches = [{ find: 'b', replace: "$&$'" }];
    assert.equal(patchText('x.ts', 'a b c', patches), "a $&$' c");
  });

  test('stops with file and place when a text is missing or there twice', () => {
    for (const text of ['a c', 'b b']) {
      assert.throws(
        () => patchText('x.ts', text, [{ find: 'b', replace: 'd' }]),
        (error) => {
          assert.deepEqual(error.details, { file: 'x.ts', find: 'b' });
          return code('recorder-changed')(error);
        },
      );
    }
  });

  test('PATCHES fit the recorder of v1.5.0', () => {
    assert.deepEqual(Object.keys(PATCHES), [RECORD, STAGE]);
    const [record, stage] = [RECORD, STAGE].map((file) =>
      patchText(file, ORIGINALS[file], PATCHES[file]),
    );
    assert.match(record, /deviceScaleFactor: 2/);
    assert.match(record, /force-device-scale-factor=2/);
    assert.match(record, /POSTS_OUT/);
    assert.match(record, /window: scene\.window/);
    assert.match(stage, /quality: 96/);
    assert.match(stage, /opacity:0;/);
    assert.equal(stage.match(/this\.events\.push/g).length, 3);
  });
});

describe('prepareCopy', () => {
  test('makes the copy in the cache, and only once', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    assert.equal(copy, join(context.config.cacheDir, 'repo', TAG));
    assert.deepEqual(context.names(), ['git', 'tar', 'npm', 'esbuild']);
    assert.equal(context.calls[0].args[0], 'archive');
    assert.equal(context.calls[0].cwd, context.config.repoDir);
    assert.deepEqual(context.calls.slice(2).map((call) => call.cwd), [copy, copy]);
    assert.match(await readFile(join(copy, RECORD), 'utf8'), /POSTS_OUT/);
    assert.ok(existsSync(join(copy, 'scripts/demos/run.ts')));

    assert.equal(await prepareCopy(context), copy);
    assert.equal(context.calls.length, 4);
  });

  test('starts again after a failed npm ci', async () => {
    const context = await createContext();
    context.answers.npm = () => ({ code: 1, stdout: '', stderr: 'npm error network' });
    await assert.rejects(prepareCopy(context), (error) => {
      assert.match(error.details.output, /npm error network/);
      return code('copy-failed')(error);
    });
    assert.equal(existsSync(join(context.config.cacheDir, 'repo', TAG, 'ready.json')), false);

    delete context.answers.npm;
    await prepareCopy(context);
    assert.deepEqual(context.names(), ['git', 'tar', 'npm', 'git', 'tar', 'npm', 'esbuild']);
  });

  test('patches a finished copy again when it has other patches', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    const patched = await readFile(join(copy, RECORD), 'utf8');
    // The state that an older version of the skill leaves.
    await writeFiles(copy, {
      'ready.json': JSON.stringify({ tag: TAG }),
      'scripts/demos/scenes/own.ts': 'own scene',
      [RECORD]: 'old patches',
    });
    context.calls.length = 0;

    await prepareCopy(context);
    assert.deepEqual(context.names(), ['git', 'git']);
    assert.deepEqual(context.calls[0].args, ['show', `${TAG}:${RECORD}`]);
    assert.equal(context.calls[0].cwd, context.config.repoDir);
    assert.equal(await readFile(join(copy, RECORD), 'utf8'), patched);
    assert.equal(await readFile(join(copy, 'scripts/demos/scenes/own.ts'), 'utf8'), 'own scene');

    await prepareCopy(context);
    assert.equal(context.calls.length, 2);
  });

  test('stops before npm ci when the recorder looks different', async () => {
    const context = await createContext();
    context.answers.tar = async (args) => {
      const files = { ...REPO_FILES, [STAGE]: 'export class Stage {}' };
      await writeFiles(args[args.indexOf('-C') + 1], files);
      return { code: 0, stdout: '', stderr: '' };
    };
    await assert.rejects(prepareCopy(context), (error) => {
      assert.equal(error.details.file, STAGE);
      return code('recorder-changed')(error);
    });
    assert.deepEqual(context.names(), ['git', 'tar']);
  });

  test('rejects an old tag', async () => {
    const context = await createContext();
    await assert.rejects(prepareCopy({ ...context, tag: 'v1.0.1' }), code('tag-too-old'));
    assert.deepEqual(context.calls, []);
  });
});

describe('recordScenes', () => {
  const recorded = (context) => context.names().filter((name) => name === 'scene').length;

  test('records a scene and uses the recording again', async () => {
    const context = await createContext();
    await prepareCopy(context);
    const [first] = await recordScenes({ ...context, ids: ['api-agent'] });
    const folder = join(context.config.cacheDir, 'recordings', TAG, 'api-agent');
    assert.deepEqual(first, {
      id: 'api-agent',
      folder,
      seconds: 2.5,
      cuts: [],
      clicks: [],
      sheet: join(folder, 'sheet.jpg'),
      reused: false,
    });
    assert.match(JSON.parse(await readFile(join(folder, 'rec.json'), 'utf8')).hash, /^[0-9a-f]{64}$/);

    const [second] = await recordScenes({ ...context, ids: ['api-agent'] });
    assert.deepEqual(second, { ...first, reused: true });
    assert.equal(recorded(context), 1);
  });

  test('stores if a scene has an agent, also for an old recording', async () => {
    const context = await createContext();
    await prepareCopy(context);
    const ids = ['api-agent', 'boards'];
    const fileOf = (id) => join(context.config.cacheDir, 'recordings', TAG, id, 'rec.json');
    const read = async (id) => JSON.parse(await readFile(fileOf(id), 'utf8'));
    await recordScenes({ ...context, ids });
    assert.equal((await read('api-agent')).hasAgent, true);
    assert.equal((await read('boards')).hasAgent, false);

    const { hasAgent, ...old } = await read('api-agent');
    await writeFile(fileOf('api-agent'), JSON.stringify(old));
    const [{ reused }] = await recordScenes({ ...context, ids: ['api-agent'] });
    assert.equal(reused, true);
    assert.deepEqual(await read('api-agent'), { ...old, hasAgent });
  });

  test('gives the clicks outside of the cuts, also for a recording that is used again', async () => {
    const context = await createContext();
    await prepareCopy(context);
    await recordScenes({ ...context, ids: ['api-agent'] });
    // A recording with clicks before, inside and after a cut.
    const file = join(context.config.cacheDir, 'recordings', TAG, 'api-agent', 'rec.json');
    const recording = JSON.parse(await readFile(file, 'utf8'));
    recording.cuts = [{ from: 2000, to: 5000 }];
    recording.events = [
      { t: 400, type: 'move', from: { x: 0, y: 0 }, to: { x: 484, y: 288 }, ms: 500 },
      { t: 1018, type: 'click', x: 484.5, y: 288 },
      { t: 3000, type: 'click', x: 10, y: 20 },
      { t: 6052, type: 'click', x: 915.67, y: 484.2 },
    ];
    await writeFile(file, JSON.stringify(recording));
    const [{ reused, clicks }] = await recordScenes({ ...context, ids: ['api-agent'] });
    assert.equal(reused, true);
    assert.deepEqual(clicks, [
      { at: 1.02, x: 485, y: 288 },
      { at: 6.05, x: 916, y: 484 },
    ]);
  });

  test('records again after a change of the scene or of a fixture', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    const again = async () => (await recordScenes({ ...context, ids: ['api-agent'] }))[0].reused;
    await again();
    await writeFiles(copy, { 'scripts/demos/scenes/boards.ts': 'other scene' });
    assert.equal(await again(), true);
    await writeFiles(copy, { 'scripts/demos/scenes/api-agent.ts': 'changed' });
    assert.equal(await again(), false);
    await writeFiles(copy, { 'scripts/demos/fixtures/api/shop.yaml': 'changed' });
    assert.equal(await again(), false);
    assert.equal(recorded(context), 3);
  });

  test('names the scenes when an id is unknown, and records nothing', async () => {
    const context = await createContext();
    await prepareCopy(context);
    await assert.rejects(recordScenes({ ...context, ids: ['boards', 'nope'] }), (error) => {
      assert.deepEqual(error.details.scenes, ['api-agent', 'boards']);
      return code('unknown-scene')(error);
    });
    assert.equal(recorded(context), 0);
  });

  test('keeps finished recordings when a later scene fails', async () => {
    const context = await createContext();
    await prepareCopy(context);
    await recordScenes({ ...context, ids: ['api-agent'] });
    const output = `${'x'.repeat(10_000)}\nNo WebView shows text=Run Once\n`;
    context.answers.scene = async (args, { env }) => {
      await writeFiles(join(env.POSTS_OUT, 'boards'), { 'error.png': 'picture' });
      return { code: 1, stdout: '', stderr: output };
    };
    await assert.rejects(recordScenes({ ...context, ids: ['api-agent', 'boards'] }), (error) => {
      const { scene, picture, output: end } = error.details;
      assert.equal(scene, 'boards');
      assert.match(end, /No WebView shows text=Run Once$/);
      assert.ok(end.length < 5000);
      assert.equal(picture, join(context.config.cacheDir, 'recordings', TAG, 'boards', 'error.png'));
      return code('recording-failed')(error);
    });
    const [kept] = await recordScenes({ ...context, ids: ['api-agent'] });
    assert.equal(kept.reused, true);
  });

  test('gives no picture when the failed run made none', async () => {
    const context = await createContext();
    await prepareCopy(context);
    const folder = join(context.config.cacheDir, 'recordings', TAG, 'boards');
    await writeFiles(folder, { 'error.png': 'of an earlier run' });
    context.answers.scene = () => ({ code: 1, stdout: '', stderr: 'no scene' });
    await assert.rejects(recordScenes({ ...context, ids: ['boards'] }), (error) => {
      assert.deepEqual(error.details, { scene: 'boards', output: 'no scene' });
      return code('recording-failed')(error);
    });
  });

  test('records again after a sheet that failed', async () => {
    const context = await createContext();
    await prepareCopy(context);
    context.answers.montage = (args) => ({ code: args.length > 1 ? 1 : 0, stdout: '', stderr: '' });
    await assert.rejects(recordScenes({ ...context, ids: ['boards'] }), code('sheet-failed'));
    const folder = join(context.config.cacheDir, 'recordings', TAG, 'boards');
    assert.equal(existsSync(join(folder, 'rec.json')), false);

    delete context.answers.montage;
    const [again] = await recordScenes({ ...context, ids: ['boards'] });
    assert.equal(again.reused, false);
    assert.equal(recorded(context), 2);
    assert.deepEqual((await readdir(folder)).sort(), ['frames', 'rec.json', 'sheet.jpg']);
  });
});

test('sheetPictures has one picture for each second outside of the cuts', () => {
  const frames = [
    { file: 'a', at: 100 },
    { file: 'b', at: 900 },
    { file: 'c', at: 3500 },
  ];
  const pictures = sheetPictures({ frames, cuts: [{ from: 1500, to: 3200 }], end: 5200 });
  assert.deepEqual(pictures, [
    { file: 'a', label: '0 s' },
    { file: 'b', label: '1 s' },
    { file: 'c', label: '4 s' },
    { file: 'c', label: '5 s' },
  ]);
});

describe('programs', () => {
  test('findPrograms gives the paths and the libraries', async () => {
    const { run, config } = await createContext();
    const programs = await findPrograms({ run, config });
    assert.equal(programs.ffmpeg, join(config.demosDir, 'system/usr/bin/ffmpeg'));
    assert.equal(programs.ffprobe, join(config.demosDir, 'system/usr/bin/ffprobe'));
    assert.equal(programs.chromium, join(config.demosDir, 'browsers/chromium/chrome-headless-shell'));
    assert.equal(programs.montage, 'montage');
    assert.equal(
      programs.font,
      join(config.demosDir, 'system/usr/share/fonts/opentype/inter/Inter-Regular.otf'),
    );
    assert.deepEqual(programs.env, { LD_LIBRARY_PATH: '/libs/one:/libs/two' });
  });

  test('findPrograms uses the unpacked ImageMagick when the system has none', async () => {
    const { run, config, answers } = await createContext();
    answers.montage = () => {
      throw new PostsError('start-failed', 'Cannot start montage (ENOENT).');
    };
    const magick = join(config.cacheDir, 'magick');
    const lib = join(magick, 'usr/lib/aarch64-linux-gnu');
    await writeFiles(magick, {
      'usr/bin/montage-im6.q16': '',
      'etc/ImageMagick-6/policy.xml': '',
      'usr/lib/aarch64-linux-gnu/ImageMagick-6.9.11/modules-Q16/coders/jpeg.so': '',
    });
    const programs = await findPrograms({ run, config });
    assert.equal(programs.montage, join(magick, 'usr/bin/montage-im6.q16'));
    assert.deepEqual(programs.env, {
      LD_LIBRARY_PATH: `/libs/one:/libs/two:${lib}`,
      MAGICK_CONFIGURE_PATH: join(magick, 'etc/ImageMagick-6'),
      MAGICK_CODER_MODULE_PATH: join(lib, 'ImageMagick-6.9.11/modules-Q16/coders'),
    });
  });

  test('findPrograms names what is missing', async () => {
    const { run, config, answers } = await createContext();
    await rm(join(config.demosDir, 'browsers'), { recursive: true });
    answers.montage = () => {
      throw new PostsError('start-failed', 'Cannot start montage (ENOENT).');
    };
    await assert.rejects(findPrograms({ run, config }), (error) => {
      assert.deepEqual(error.details.missing, ['Chromium', 'ImageMagick']);
      return code('no-tools')(error);
    });
  });

  test('makeSheet puts four labelled pictures into a row', async () => {
    const calls = [];
    const run = async (file, args) => {
      calls.push([file, ...args]);
      return { code: 0, stdout: '', stderr: '' };
    };
    const pictures = [{ file: '/a.jpg', label: '0 s' }];
    const programs = { montage: 'montage', font: '/inter.otf', env: {} };
    await makeSheet({ programs, pictures, target: '/s.jpg', run });
    const [call] = calls;
    assert.equal(call[0], 'montage');
    assert.equal(call[call.indexOf('-tile') + 1], '4x');
    assert.equal(call[call.indexOf('-font') + 1], '/inter.otf');
    assert.equal(call[call.indexOf('-label') + 1], '0 s');
    assert.match(call[call.indexOf('-label') + 2], /^\/a\.jpg/);
    assert.equal(call.at(-1), '/s.jpg');
  });
});

test('run reports a timeout also when the program ends with a code of its own', async () => {
  const script = "process.on('SIGTERM', () => process.exit(1)); setInterval(() => {}, 1000);";
  const call = runProgram(process.execPath, ['-e', script], { timeoutMs: 1000 });
  await assert.rejects(call, code('timeout'));
});

describe('the commands setup and record', () => {
  async function call(context, ...args) {
    let text = '';
    const write = (chunk) => (text += chunk);
    const { config, run } = context;
    const exitCode = await main(args, { config, run, write });
    return { exitCode, output: JSON.parse(text) };
  }

  test('setup gives the copy and its scenes, record gives the recordings', async () => {
    const context = await createContext();
    const setup = await call(context, 'setup', '1.5.0');
    assert.equal(setup.exitCode, 0);
    assert.equal(setup.output.tag, TAG);
    assert.equal(setup.output.copy, join(context.config.cacheDir, 'repo', TAG));
    assert.deepEqual(setup.output.scenes, ['api-agent', 'boards']);

    const record = await call(context, 'record', TAG, 'boards');
    assert.equal(record.exitCode, 0);
    assert.deepEqual(record.output.recordings.map(({ id }) => id), ['boards']);
  });

  test('stop while another run works, and leave its lock', async () => {
    const context = await createContext();
    const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    const lock = join(context.config.cacheDir, 'lock');
    try {
      await writeFile(lock, String(other.pid));
      for (const args of [['setup', TAG], ['record', TAG, 'boards']]) {
        const { exitCode, output } = await call(context, ...args);
        assert.equal(exitCode, 1);
        assert.equal(output.code, 'busy');
        assert.equal(output.details.pid, other.pid);
      }
      assert.deepEqual(context.calls, []);
      assert.equal(await readFile(lock, 'utf8'), String(other.pid));
    } finally {
      other.kill();
      await once(other, 'exit');
    }
    // Now the lock belongs to a dead process.
    assert.equal((await call(context, 'setup', TAG)).exitCode, 0);
    assert.equal(existsSync(lock), false);
  });

  test('remove the lock after an error', async () => {
    const context = await createContext();
    assert.equal((await call(context, 'record', TAG, 'nope')).output.code, 'unknown-scene');
    assert.equal(existsSync(join(context.config.cacheDir, 'lock')), false);
  });

  test('end their program when they get SIGTERM or SIGINT', async () => {
    const posts = '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/posts.mjs';
    for (const signal of ['SIGTERM', 'SIGINT']) {
      const home = await tempDir();
      // A slow program that cleans up at SIGTERM.
      const slow = `#!${process.execPath}
        const { writeFileSync } = require('node:fs');
        process.on('SIGTERM', () => setTimeout(() => {
          writeFileSync('${home}/cleaned', '');
          process.exit(1);
        }, 100));
        setInterval(() => {}, 1000);
        writeFileSync('${home}/started', '');`;
      await writeFiles(home, { 'bin/montage': slow });
      await chmod(join(home, 'bin/montage'), 0o755);
      const child = spawn(process.execPath, [fileURLToPath(new URL(posts, import.meta.url)), 'setup', TAG], {
        env: { ...process.env, HOME: home, PATH: join(home, 'bin') },
      });
      let text = '';
      child.stdout.on('data', (chunk) => (text += chunk));
      while (!existsSync(join(home, 'started')) && child.exitCode === null) await setTimeout(20);
      const lock = join(home, '.cache/aitoolbelt-posts/lock');
      assert.equal(await readFile(lock, 'utf8'), String(child.pid));
      child.kill(signal);
      const [exitCode] = await once(child, 'close');
      assert.equal(exitCode, 1);
      assert.equal(JSON.parse(text).code, 'stopped');
      assert.ok(existsSync(join(home, 'cleaned')));
      assert.equal(existsSync(lock), false);
    }
  });

  test('reject a wrong call', async () => {
    const context = await createContext();
    for (const args of [['setup'], ['setup', 'abc'], ['record', TAG], ['record']]) {
      assert.equal((await call(context, ...args)).output.code, 'usage', args.join(' '));
    }
    assert.deepEqual(context.calls, []);
  });
});
