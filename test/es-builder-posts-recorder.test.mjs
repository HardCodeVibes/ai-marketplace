// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { promisify } from 'node:util';

import { main } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/posts.mjs';
import { loadConfig, PostsError, run as runProgram } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
import { hashFiles, listScenes, PATCHES, patchText, prepareCopy, readSceneInfo, recordScenes, sheetPictures } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/recorder.mjs';
import { checkInstall, findPrograms, installPrograms, makeSheet } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/tools.mjs';

const TAG = 'webui-v1.1.0';
const DEMOS = 'scripts/demos';
const RECORD = `${DEMOS}/record.sh`;
const code = (expected) => (error) => error instanceof PostsError && error.code === expected;

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'es-posts-'));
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

// Files with only the texts that the script changes. es-builder has another license than this project.
const RECORDER = Object.fromEntries(
  Object.entries(PATCHES).map(([file, patches]) => [file, patches.map(({ find }) => find).join('\n')]),
);

async function createRepo() {
  const repoDir = await tempDir();
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  const git = (...args) => promisify(execFile)('git', args, { cwd: repoDir, env });
  const commit = async (files) => {
    await writeFiles(repoDir, files);
    await git('add', '--all');
    await git('commit', '--quiet', '-m', 'change');
  };
  await git('init', '--quiet', '-b', 'main');
  await commit({ 'webui/main.go': 'released', [`${DEMOS}/scenes/gone.mjs`]: 'old scene', [`${DEMOS}/old.mjs`]: 'old' });
  await git('tag', TAG);
  await git('rm', '--quiet', '-r', DEMOS);
  await commit({
    ...RECORDER,
    'webui/main.go': 'later',
    [`${DEMOS}/lib/browser.mjs`]: 'browser',
    [`${DEMOS}/scenes/tv.sh`]: 'tv',
    [`${DEMOS}/scenes/upload.mjs`]: 'upload',
    [`${DEMOS}/scenes/update.mjs`]: 'update',
    [`${DEMOS}/scenes/overview.sh`]: 'overview',
  });
  return { repoDir, commit };
}

const LIB = `sys/usr/lib/${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-linux-gnu`;
const TOOL_FILES = {
  'browsers/chromium/chrome-headless-shell': '',
  'node/node_modules/playwright-core/package.json': '{}',
  'sys/usr/bin/ffmpeg': '',
  'sys/usr/bin/ffprobe': '',
  ...Object.fromEntries(
    ['packages', 'browser', 'games', 'bundle', 'theme', 'fceumm', 'emulationstation'].map((name) => [`stamps/${name}`, '']),
  ),
};

// A browser that draws nothing. It writes a file for each picture.
function fakeBrowser(pages = []) {
  return async () => ({
    newPage: async () => ({
      goto: async (url) => pages.push(await readFile(new URL(url), 'utf8')),
      evaluate: async () => {},
      screenshot: async ({ path }) => writeFile(path, 'picture'),
    }),
    close: async () => {},
  });
}

// A real repository with fake programs. answers can change the result of one program.
async function createContext() {
  const { repoDir, commit } = await createRepo();
  const [cacheDir, demosDir] = [await tempDir(), await tempDir()];
  const loaded = await loadConfig();
  // The scenes of this repository are other files than those of es-builder.
  const scenes = { ...loaded.scenes };
  for (const [id, name] of [['tv', 'tv.sh'], ['upload', 'upload.mjs'], ['overview', 'overview.sh']]) {
    scenes[id] = { ...scenes[id], hash: await hashFiles([join(repoDir, DEMOS, 'scenes', name)]) };
  }
  const config = { ...loaded, scenes, repoDir, cacheDir, demosDir };
  await writeFiles(demosDir, TOOL_FILES);
  const calls = [];
  const answers = {};
  const size = { width: 2176, height: 1360 };
  const steps = {
    bash: async (args) => {
      const id = args.at(-1);
      await writeFiles(join(demosDir, 'work', id), { 'raw.mp4': 'video' });
    },
    ffprobe: async () =>
      JSON.stringify({ streams: [{ codec_type: 'video', ...size }], format: { duration: '0.100000' } }),
    ffmpeg: async (args) => {
      for (const name of ['00000.jpg', '00001.jpg', '00002.jpg']) await writeFile(join(dirname(args.at(-1)), name), 'frame');
    },
  };
  const run = async (file, args, options = {}) => {
    const name = file.split('/').at(-1);
    if (name === 'git' || name === 'tar') return runProgram(file, args, options);
    calls.push({ name, args, env: options.env });
    if (answers[name]) return answers[name](args, options);
    return { code: 0, stdout: (await steps[name](args, options)) ?? '', stderr: '' };
  };
  const recorded = () => calls.filter(({ name }) => name === 'bash').length;
  return { run, config, calls, answers, size, commit, recorded, tag: TAG, openBrowser: fakeBrowser() };
}

describe('patchText', () => {
  test('changes a text once and puts in the version', () => {
    const patches = [{ find: 'b', replace: "$&$' VERSION" }];
    assert.equal(patchText('x.sh', 'a b c', patches, '1.1.0'), "a $&$' 1.1.0 c");
  });

  test('stops with file and place when a text is missing or there twice', () => {
    for (const text of ['a c', 'b b']) {
      assert.throws(
        () => patchText('x.sh', text, [{ find: 'b', replace: 'd' }], '1.1.0'),
        (error) => {
          assert.deepEqual(error.details, { file: 'x.sh', find: 'b' });
          return code('recorder-changed')(error);
        },
      );
    }
  });

  test('the recorder in /workspace/es-builder fits', async (t) => {
    const { repoDir } = await loadConfig();
    if (!existsSync(join(repoDir, DEMOS))) return t.skip('There is no es-builder here.');
    for (const [file, patches] of Object.entries(PATCHES)) {
      const text = patchText(file, await readFile(join(repoDir, file), 'utf8'), patches, '7.8.9');
      assert.doesNotMatch(text, /=VERSION|'VERSION/);
      if (file.endsWith('webui.sh')) assert.equal(text.match(/7\.8\.9/g).length, 2);
    }
  });
});

describe('prepareCopy', () => {
  test('has the web UI of the release and the newest recorder', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    assert.equal(copy, join(context.config.cacheDir, 'repo', TAG));
    assert.equal(await readFile(join(copy, 'webui/main.go'), 'utf8'), 'released');
    assert.equal(existsSync(join(copy, DEMOS, 'old.mjs')), false);
    assert.deepEqual(await listScenes(copy, context.config), ['overview', 'tv', 'upload']);
    assert.match(await readFile(join(copy, DEMOS, 'lib/webui.sh'), 'utf8'), /main\.version=1\.1\.0"/);
  });

  test('keeps a scene that the agent added, also after a change of the recorder', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    await writeFiles(copy, { [`${DEMOS}/scenes/own.mjs`]: 'own scene' });
    const own = () => readFile(join(copy, DEMOS, 'scenes/own.mjs'), 'utf8');
    await prepareCopy(context);
    assert.equal(await own(), 'own scene');

    await context.commit({ [`${DEMOS}/lib/browser.mjs`]: 'new browser' });
    await prepareCopy(context);
    assert.equal(await readFile(join(copy, DEMOS, 'lib/browser.mjs'), 'utf8'), 'new browser');
    assert.equal(await readFile(join(copy, 'webui/main.go'), 'utf8'), 'released');
    assert.equal(await own(), 'own scene');
  });

  test('stops when the recorder looks different, and works after the next change', async () => {
    const context = await createContext();
    await context.commit({ [RECORD]: 'other' });
    await assert.rejects(prepareCopy(context), code('recorder-changed'));
    await context.commit({ [RECORD]: RECORDER[RECORD] });
    await prepareCopy(context);
  });

  test('rejects an old tag', async () => {
    const context = await createContext();
    await assert.rejects(prepareCopy({ ...context, tag: 'webui-v1.0.0' }), code('tag-too-old'));
  });
});

describe('readSceneInfo', () => {
  const infoOf = async (context, copy, id) => readSceneInfo(copy, id, context.config);

  test('knows the scenes of es-builder', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    const { works, replayed } = context.config.scenes.upload;
    assert.deepEqual(await infoOf(context, copy, 'upload'), { density: 2, isGame: false, works, replayed });
    assert.equal((await infoOf(context, copy, 'tv')).isGame, true);
  });

  test('wants the credits when es-builder changed a scene, and keeps its size', async () => {
    const context = await createContext();
    await context.commit({ [`${DEMOS}/scenes/tv.sh`]: 'another game' });
    const copy = await prepareCopy(context);
    await assert.rejects(infoOf(context, copy, 'tv'), code('no-credits'));
    await context.commit({ [`${DEMOS}/scenes/overview.sh`]: '# credits: {"works": ["nova"], "replayed": []}' });
    await prepareCopy(context);
    assert.deepEqual(await infoOf(context, copy, 'overview'), { density: 2, isGame: true, works: ['nova'], replayed: [] });
  });

  // When this fails, look at what the scene shows now. Then change works, replayed and hash in config.json.
  test('config.json fits the scenes in /workspace/es-builder', async (t) => {
    const { repoDir, scenes } = await loadConfig();
    if (!existsSync(join(repoDir, DEMOS))) return t.skip('There is no es-builder here.');
    const names = (await readdir(join(repoDir, DEMOS, 'scenes'))).sort();
    for (const [id, { hash }] of Object.entries(scenes)) {
      const files = names.filter((name) => name === `${id}.mjs` || name === `${id}.sh`);
      assert.equal(await hashFiles(files.map((name) => join(repoDir, DEMOS, 'scenes', name))), hash, id);
    }
  });

  test('wants the credits in a new and in a changed scene', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    for (const [name, text] of [
      ['own.mjs', 'no line'],
      ['upload.mjs', 'changed'],
      ['own.mjs', '// credits: {"works": ["mario"], "replayed": []}'],
      ['own.mjs', '// credits: {"works": ["thwaite"]}'],
      ['own.mjs', '// credits: {"works": "thwaite", "replayed": []}'],
      ['own.mjs', '// credits: {works}'],
    ]) {
      await writeFiles(copy, { [`${DEMOS}/scenes/${name}`]: text });
      await assert.rejects(infoOf(context, copy, name.split('.')[0]), (error) => {
        assert.equal(error.details.file, join(copy, DEMOS, 'scenes', name));
        return code('no-credits')(error);
      });
    }
  });

  test('reads the credits of a new scene', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    await writeFiles(copy, {
      [`${DEMOS}/scenes/own.mjs`]: 'a();\n// credits: {"works": ["thwaite"], "replayed": ["Wi-Fi"]}\nb();',
      [`${DEMOS}/scenes/screen.sh`]: '# credits: {"works": [], "replayed": []}\n',
    });
    assert.deepEqual(await infoOf(context, copy, 'own'), { density: 2, isGame: false, works: ['thwaite'], replayed: ['Wi-Fi'] });
    assert.deepEqual(await infoOf(context, copy, 'screen'), { density: 1, isGame: true, works: [], replayed: [] });
  });
});

describe('recordScenes', () => {
  test('records a scene and uses the recording again', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    const [first] = await recordScenes({ ...context, ids: ['upload'] });
    const folder = join(context.config.cacheDir, 'recordings', TAG, 'upload');
    assert.deepEqual(first, {
      id: 'upload',
      seconds: 0.1,
      window: { width: 1088, height: 680 },
      sheet: join(folder, 'sheet.jpg'),
      reused: false,
      works: ['thwaite', 'libbet'],
      replayed: [],
    });
    const call = context.calls.find(({ name }) => name === 'bash');
    assert.deepEqual(call.args, [join(copy, RECORD), 'upload']);
    assert.equal(call.env.DEMOS_CACHE, context.config.demosDir);

    const recording = JSON.parse(await readFile(join(folder, 'rec.json'), 'utf8'));
    assert.deepEqual([recording.end, recording.isGame], [100, false]);
    assert.deepEqual(recording.frames.map(({ at }) => Math.round(at)), [0, 33, 67]);
    assert.ok(recording.frames.every(({ file }) => existsSync(file)));

    const [second] = await recordScenes({ ...context, ids: ['upload'] });
    assert.deepEqual(second, { ...first, reused: true });
    assert.equal(context.recorded(), 1);
  });

  test('takes the size of the TV as it is', async () => {
    const context = await createContext();
    await prepareCopy(context);
    Object.assign(context.size, { width: 1280, height: 720 });
    const [{ window }] = await recordScenes({ ...context, ids: ['tv'] });
    assert.deepEqual(window, { width: 1280, height: 720 });
  });

  test('records again after a change of the scene or of the recorder, not of another scene', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    const credits = '// credits: {"works": [], "replayed": []}';
    const own = `${DEMOS}/scenes/own.mjs`;
    await writeFiles(copy, { [own]: credits });
    const again = async () => (await recordScenes({ ...context, ids: ['own'] }))[0].reused;
    await again();
    await writeFiles(copy, { [`${DEMOS}/scenes/upload.mjs`]: 'other scene' });
    assert.equal(await again(), true);
    await writeFiles(copy, { [own]: `${credits}\nchanged` });
    assert.equal(await again(), false);
    await writeFiles(copy, { [`${DEMOS}/lib/browser.mjs`]: 'changed' });
    assert.equal(await again(), false);
  });

  test('lets the recorder know a new scene', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    await writeFiles(copy, { [`${DEMOS}/scenes/own.mjs`]: '// credits: {"works": [], "replayed": []}' });
    await recordScenes({ ...context, ids: ['own'] });
    assert.equal(context.calls[0].env.POSTS_SCENE, 'own');
    assert.match(await readFile(join(copy, RECORD), 'utf8'), /DEMOS_IDS=.*POSTS_SCENE/);
  });

  test('names the scenes when an id is unknown or blocked, and records nothing', async () => {
    const context = await createContext();
    await prepareCopy(context);
    for (const id of ['nope', 'update']) {
      await assert.rejects(recordScenes({ ...context, ids: ['upload', id] }), (error) => {
        assert.deepEqual(error.details.scenes, ['overview', 'tv', 'upload']);
        return code('unknown-scene')(error);
      });
    }
    assert.equal(context.recorded(), 0);
  });

  test('wants all credits before the first recording', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    await writeFiles(copy, { [`${DEMOS}/scenes/own.mjs`]: 'no line' });
    await assert.rejects(recordScenes({ ...context, ids: ['upload', 'own'] }), code('no-credits'));
    assert.equal(context.recorded(), 0);
  });

  test('keeps the old recording when a new one fails', async () => {
    const context = await createContext();
    const copy = await prepareCopy(context);
    const file = `${DEMOS}/scenes/own.mjs`;
    const credits = '// credits: {"works": [], "replayed": []}';
    await writeFiles(copy, { [file]: credits });
    await recordScenes({ ...context, ids: ['own'] });
    await writeFiles(copy, { [file]: `${credits}\nbroken` });
    context.answers.bash = () => ({ code: 1, stdout: '', stderr: 'Timeout 30000ms exceeded' });
    await assert.rejects(recordScenes({ ...context, ids: ['own'] }), (error) => {
      assert.deepEqual(error.details, { scene: 'own', output: 'Timeout 30000ms exceeded' });
      return code('recording-failed')(error);
    });
    await writeFiles(copy, { [file]: credits });
    assert.equal((await recordScenes({ ...context, ids: ['own'] }))[0].reused, true);
  });
});

test('sheetPictures has one picture for each second', () => {
  const frames = [{ file: 'a', at: 0 }, { file: 'b', at: 900 }, { file: 'c', at: 1900 }];
  assert.deepEqual(sheetPictures({ frames, end: 2100 }), [
    { file: 'a', label: '0 s' },
    { file: 'b', label: '1 s' },
    { file: 'c', label: '2 s' },
  ]);
});

describe('programs', () => {
  test('findPrograms gives the paths and the libraries', async () => {
    const { config } = await createContext();
    const programs = await findPrograms({ config });
    assert.equal(programs.ffmpeg, join(config.demosDir, 'sys/usr/bin/ffmpeg'));
    assert.equal(programs.ffprobe, join(config.demosDir, 'sys/usr/bin/ffprobe'));
    assert.equal(programs.chromium, join(config.demosDir, 'browsers/chromium/chrome-headless-shell'));
    assert.equal(programs.playwright, join(config.demosDir, 'node/node_modules/playwright-core'));
    assert.ok(programs.env.LD_LIBRARY_PATH.startsWith(`${join(config.demosDir, LIB)}:`));
  });

  test('findPrograms names what is missing', async () => {
    const { config } = await createContext();
    await rm(join(config.demosDir, 'browsers'), { recursive: true });
    await rm(join(config.demosDir, 'stamps/theme'));
    await assert.rejects(findPrograms({ config }), (error) => {
      assert.deepEqual(error.details.missing, ['Chromium', 'theme']);
      return code('no-tools')(error);
    });
  });

  test('installs only inside a container, and only what is missing', async () => {
    const { config, run, calls, answers } = await createContext();
    await checkInstall({ config, canInstall: false });
    await installPrograms({ run, config, copy: '/copy' });
    assert.deepEqual(calls, []);

    const stamp = join(config.demosDir, 'stamps/games');
    await rm(stamp);
    await assert.rejects(checkInstall({ config, canInstall: false }), code('no-tools'));
    answers.bash = async () => {
      await writeFile(stamp, '');
      return { code: 0, stdout: '', stderr: '' };
    };
    await installPrograms({ run, config, copy: '/copy' });
    assert.match(calls[0].args[0], /recorder\/setup\.sh$/);
    assert.deepEqual(calls[0].args.slice(1), ['/copy', config.demosDir]);
  });

  test('a failed installation gives the end of its output', async () => {
    const { config, run, answers } = await createContext();
    await rm(join(config.demosDir, 'stamps/games'));
    answers.bash = () => ({ code: 1, stdout: '', stderr: 'no space left' });
    await assert.rejects(installPrograms({ run, config, copy: '/copy' }), (error) => {
      assert.match(error.details.output, /no space left/);
      return code('install-failed')(error);
    });
  });

  test('makeSheet shows each picture with its label', async () => {
    const pages = [];
    const target = join(await tempDir(), 'sheet.jpg');
    const pictures = [{ file: '/a b.jpg', label: '0 s' }, { file: '/c.jpg', label: '1 s' }];
    assert.equal(await makeSheet({ pictures, target, openBrowser: fakeBrowser(pages) }), target);
    assert.match(pages[0], /file:\/\/\/a%20b\.jpg[^]*0 s[^]*file:\/\/\/c\.jpg[^]*1 s/);
    assert.deepEqual(await readdir(dirname(target)), ['sheet.jpg']);
  });
});

describe('the commands setup and record', () => {
  async function call(context, ...args) {
    let text = '';
    const write = (chunk) => (text += chunk);
    const { config, run, openBrowser } = context;
    const exitCode = await main(args, { config, run, openBrowser, write });
    return { exitCode, output: JSON.parse(text) };
  }

  test('setup gives the copy and its scenes, record gives the recordings', async () => {
    const context = await createContext();
    const setup = await call(context, 'setup', '1.1.0');
    assert.equal(setup.exitCode, 0);
    assert.equal(setup.output.tag, TAG);
    assert.equal(setup.output.copy, join(context.config.cacheDir, 'repo', TAG));
    assert.deepEqual(setup.output.scenes, ['overview', 'tv', 'upload']);
    const record = await call(context, 'record', TAG, 'upload', 'tv');
    assert.equal(record.exitCode, 0);
    assert.deepEqual(record.output.recordings.map(({ id }) => id), ['upload', 'tv']);
  });

  test('stop while another run works, and leave its lock', async () => {
    const context = await createContext();
    const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    const lock = join(context.config.cacheDir, 'lock');
    try {
      await writeFile(lock, String(other.pid));
      for (const args of [['setup', TAG], ['record', TAG, 'upload']]) {
        assert.equal((await call(context, ...args)).output.code, 'busy');
      }
      assert.equal(await readFile(lock, 'utf8'), String(other.pid));
    } finally {
      other.kill();
      await once(other, 'exit');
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
