// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';

import { main } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/posts.mjs';
import { loadConfig, PostsError, run as runProgram } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
import { checkProbe, checkVideo, isFastStart, renderStills, renderVideo } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/video.mjs';

const BASE = '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
const STORYBOARD = await readFile(new URL('fixtures/es-builder-storyboard.json', import.meta.url), 'utf8');
const RECORDING = {
  window: { width: 1088, height: 680 },
  end: 40_000,
  frames: [{ file: '/tmp/upload/00000.jpg', at: 20 }],
  isGame: false,
  works: ['thwaite'],
  replayed: [],
};
const RECORDINGS = {
  tv: { ...RECORDING, isGame: true, works: ['epicnoir', 'nova'] },
  upload: RECORDING,
};
const NOW = new Date(2026, 11, 28, 9, 5, 7);
const VIDEO = '20261228090507_es-builder.mp4';
const OLD_VIDEO = '20261227180000_es-builder.mp4';
const ANY_VIDEO = '<YYYYMMDDhhmmss>_es-builder.mp4';
const code = (expected) => (error) => error instanceof PostsError && error.code === expected;

const temps = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'posts-'));
  temps.push(dir);
  return dir;
}
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

// A session with a storyboard and its recording, a browser that draws nothing, and fake programs.
async function createContext({ ffmpegCode = 0, screenshot, evaluate = async () => {} } = {}) {
  const [folder, cacheDir] = [await tempDir(), await tempDir()];
  const config = { ...(await loadConfig()), cacheDir };
  await writeFile(join(folder, 'storyboard.json'), STORYBOARD);
  for (const [id, recording] of Object.entries(RECORDINGS)) {
    const target = join(cacheDir, 'recordings', 'webui-v1.1.0', id);
    await mkdir(target, { recursive: true });
    await writeFile(join(target, 'rec.json'), JSON.stringify(recording));
  }

  const counts = { opened: 0, closed: 0, pictures: 0 };
  const sheets = [];
  const openBrowser = async () => {
    counts.opened += 1;
    const page = {
      on() {},
      goto: async (url) => {
        if (url.endsWith('.jpg.html')) sheets.push(await readFile(new URL(url), 'utf8'));
      },
      evaluate,
      screenshot:
        screenshot ??
        (async ({ path }) => {
          counts.pictures += 1;
          await writeFile(path, 'picture');
        }),
    };
    return { newPage: async () => page, close: async () => (counts.closed += 1) };
  };
  const calls = [];
  const run = async (file, args) => {
    calls.push({ file, args });
    if (file === 'ffmpeg' && args.includes('-framerate')) {
      await writeFile(args.at(-1), 'new video');
      return { code: ffmpegCode, stdout: '', stderr: 'reason' };
    }
    if (args.includes('passthrough')) await writeFile(args.at(-1).replace('%03d', '000'), 'picture');
    return { code: 0, stdout: '', stderr: '' };
  };
  const programs = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', env: {} };
  return { folder, config, programs, run, openBrowser, now: () => NOW, workers: 3, counts, calls, sheets };
}

const goodProbe = () => ({
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p', r_frame_rate: '30/1' },
  ],
  format: { duration: '49.033000' },
});
const FILE = { fastStart: true, bytes: 12_000_000 };

describe('checkProbe', () => {
  const rules = (change, file) => {
    const probe = goodProbe();
    change(probe, probe.streams[0]);
    return checkProbe(probe, { ...FILE, ...file }).map(({ rule }) => rule);
  };

  test('accepts a good video, also 0.1 seconds outside of the length', () => {
    assert.deepEqual(rules(() => {}), []);
    for (const duration of ['29.900000', '60.100000']) {
      assert.deepEqual(rules((probe) => (probe.format.duration = duration)), []);
    }
  });

  test('names each single difference', () => {
    const cases = {
      length: [(probe) => (probe.format.duration = '60.2'), (probe) => (probe.format.duration = '29.8')],
      resolution: [(_, video) => Object.assign(video, { width: 1280, height: 720 })],
      'frame-rate': [(_, video) => (video.r_frame_rate = '25/1')],
      codec: [(_, video) => (video.codec_name = 'hevc')],
      'pixel-format': [(_, video) => (video.pix_fmt = 'yuv444p')],
      audio: [(probe) => probe.streams.push({ codec_type: 'audio', codec_name: 'aac' })],
    };
    for (const [rule, changes] of Object.entries(cases)) {
      for (const change of changes) assert.deepEqual(rules(change), [rule]);
    }
    assert.deepEqual(rules(() => {}, { fastStart: false }), ['faststart']);
    assert.deepEqual(rules(() => {}, { bytes: 91_000_000 }), ['file-size']);
  });

  test('names a file without a picture track', () => {
    assert.deepEqual(rules((probe) => (probe.streams = [])), ['codec']);
  });
});

test('isFastStart reads the order of the boxes', async () => {
  const box = (type, size) => {
    const data = Buffer.alloc(size);
    data.writeUInt32BE(size);
    data.write(type, 4, 'latin1');
    return data;
  };
  // A size of 1 means that the real size follows in 8 bytes.
  const large = box('free', 40);
  large.writeUInt32BE(1);
  large.writeBigUInt64BE(40n, 8);
  const file = join(await tempDir(), 'x.mp4');
  const read = async (...boxes) => {
    await writeFile(file, Buffer.concat(boxes));
    return isFastStart(file);
  };
  assert.equal(await read(box('ftyp', 24), box('moov', 100), box('mdat', 50)), true);
  assert.equal(await read(box('ftyp', 24), large, box('moov', 100), box('mdat', 50)), true);
  assert.equal(await read(box('ftyp', 24), box('mdat', 50), box('moov', 100)), false);
  assert.equal(await read(Buffer.from('no video')), false);
});

describe('renderVideo', () => {
  test('draws each picture once and makes the video and its sheet', async () => {
    const context = await createContext();
    const result = await renderVideo(context);
    assert.equal(result.video, join(context.folder, VIDEO));
    assert.equal(result.seconds, 49);
    assert.equal(await readFile(result.video, 'utf8'), 'new video');
    assert.ok(existsSync(result.sheet));
    assert.deepEqual(context.counts, { opened: 4, closed: 4, pictures: 49 * 30 + 1 });
    // The pictures need much room.
    assert.equal(existsSync(join(context.config.cacheDir, 'work', 'frames')), false);
  });

  test('replaces the old video, also in the same second, and keeps other files', async () => {
    const context = await createContext();
    for (const name of [OLD_VIDEO, VIDEO, 'my-own.mp4']) await writeFile(join(context.folder, name), 'old');
    await renderVideo(context);
    const names = (await readdir(context.folder)).filter((name) => name.endsWith('.mp4'));
    assert.deepEqual(names.sort(), [VIDEO, 'my-own.mp4']);
    assert.equal(await readFile(join(context.folder, VIDEO), 'utf8'), 'new video');
  });

  test('keeps the old video when ffmpeg fails', async () => {
    const context = await createContext({ ffmpegCode: 1 });
    const video = join(context.folder, OLD_VIDEO);
    await writeFile(video, 'old video');
    await assert.rejects(renderVideo(context), code('render-failed'));
    assert.equal(await readFile(video, 'utf8'), 'old video');
    assert.deepEqual((await readdir(context.folder)).sort(), [OLD_VIDEO, 'storyboard.json']);
  });

  test('keeps the old video and closes all browsers when a picture fails', async () => {
    const screenshot = async () => {
      throw new Error('page crashed');
    };
    const context = await createContext({ screenshot });
    const video = join(context.folder, OLD_VIDEO);
    await writeFile(video, 'old video');
    await assert.rejects(renderVideo(context), code('render-failed'));
    assert.equal(await readFile(video, 'utf8'), 'old video');
    assert.equal(context.counts.closed, context.counts.opened);
  });

  test('finds the recordings of a short tag', async () => {
    const context = await createContext();
    await writeFile(join(context.folder, 'storyboard.json'), STORYBOARD.replace('"webui-v1.1.0"', '"1.1.0"'));
    assert.equal((await renderVideo(context)).seconds, 49);
  });

  test('writes the credits into facts.md, and keeps its other text', async () => {
    const context = await createContext();
    const file = join(context.folder, 'facts.md');
    await writeFile(file, '# Facts\n');
    await renderVideo(context);
    const text = await readFile(file, 'utf8');
    assert.match(text, /^# Facts\n/);
    assert.match(text, /EpicNoir[^]*Nova the Squirrel[^]*Thwaite/);
  });

  test('names credits that do not fit, and keeps the old video', async () => {
    const evaluate = async (_, data) => {
      if (data?.scenes) throw new Error('page.evaluate: Error: credits-too-long');
    };
    const context = await createContext({ evaluate });
    await writeFile(join(context.folder, OLD_VIDEO), 'old video');
    await assert.rejects(renderVideo(context), code('credits-too-long'));
    assert.deepEqual((await readdir(context.folder)).sort(), [OLD_VIDEO, 'storyboard.json']);
  });

  test('starts nothing when the storyboard has a problem', async () => {
    const context = await createContext();
    await writeFile(join(context.folder, 'storyboard.json'), STORYBOARD.replaceAll('"upload"', '"usb"'));
    await assert.rejects(renderVideo(context), (error) => {
      assert.match(error.details.problems[0].message, /^scenes\[4\]\.recording: /);
      return code('storyboard')(error);
    });
    assert.equal(context.counts.opened, 0);
  });
});

describe('renderStills', () => {
  test('makes a sheet of the wanted moments', async () => {
    const context = await createContext();
    const sheet = await renderStills({ ...context, times: [1, 2.5] });
    assert.ok(existsSync(sheet));
    assert.equal(context.counts.pictures, 2 + 1);
    assert.match(context.sheets[0], /2\.5 s/);
  });

  test('chooses the moments when there are none', async () => {
    const context = await createContext();
    await renderStills(context);
    // One for each hook, logo, card, end and caption, and one for the sheet.
    assert.equal(context.counts.pictures, 5 + 4 + 1);
  });

  test('refuses a moment after the end of the film', async () => {
    const context = await createContext();
    await assert.rejects(renderStills({ ...context, times: [51] }), code('usage'));
  });
});

test('a stop ends the browsers, also one that starts later', async () => {
  // The stop is for the whole process, so this needs a process of its own.
  const script = `
    import { endAtStop, reasonOf, stopPrograms } from '${new URL(BASE, import.meta.url).href}';
    const ended = [];
    endAtStop(() => ended.push('open'));
    endAtStop(() => ended.push('closed'))();
    stopPrograms();
    endAtStop(() => ended.push('late'));
    console.log(JSON.stringify([ended, reasonOf(new Error('page closed')).code]));`;
  const { stdout } = await runProgram(process.execPath, ['--input-type=module', '-e', script]);
  assert.deepEqual(JSON.parse(stdout), [['open', 'late'], 'stopped']);
});

describe('checkVideo', () => {
  test('names a missing video, but only when there is a storyboard', async () => {
    const context = await createContext();
    const findings = await checkVideo(context.folder, context);
    assert.deepEqual(findings.map(({ file, rule }) => [file, rule]), [[ANY_VIDEO, 'missing-file']]);
    await rm(join(context.folder, 'storyboard.json'));
    assert.deepEqual(await checkVideo(context.folder, context), []);
  });

  test('names a video that is older than the storyboard, and missing credits', async () => {
    const context = await createContext();
    context.config.demosDir = await tempDir();
    const tools = [
      ...['browsers/chrome-headless-shell', 'node/node_modules/playwright-core/package.json'],
      ...['sys/usr/bin/ffmpeg', 'sys/usr/bin/ffprobe'],
      ...['packages', 'browser', 'games', 'bundle', 'theme', 'fceumm', 'emulationstation'].map((name) => `stamps/${name}`),
    ];
    for (const name of tools) {
      const file = join(context.config.demosDir, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, '');
    }
    const run = async (file, args) =>
      file.endsWith('/ffprobe')
        ? { code: 0, stdout: JSON.stringify(goodProbe()), stderr: '' }
        : context.run(file, args);
    const check = async (wanted) =>
      (await checkVideo(context.folder, { ...context, run })).filter(({ rule }) => rule === wanted);
    const outdated = () => check('outdated');

    await renderVideo(context);
    assert.deepEqual(await outdated(), []);
    const later = new Date(Date.now() + 5000);
    await utimes(join(context.folder, 'storyboard.json'), later, later);
    const [finding] = await outdated();
    assert.equal(finding.file, VIDEO);
    assert.match(finding.message, /render/);

    assert.deepEqual(await check('credits'), []);
    await writeFile(join(context.folder, 'facts.md'), '# Facts\n');
    const [credits] = await check('credits');
    assert.equal(credits.file, 'facts.md');
  });

  test('names a storyboard that is no JSON', async () => {
    const context = await createContext();
    await writeFile(join(context.folder, 'storyboard.json'), '{');
    const [finding] = await checkVideo(context.folder, context);
    assert.deepEqual([finding.file, finding.rule], ['storyboard.json', 'json']);
  });

  test('is part of the command check', async () => {
    const context = await createContext();
    let output = '';
    const deps = { ...context, write: (chunk) => (output += chunk) };
    assert.equal(await main(['check', context.folder], deps), 0);
    const { problems } = JSON.parse(output);
    assert.ok(problems.some(({ file, rule }) => file === ANY_VIDEO && rule === 'missing-file'));
  });
});

test('the film page has no text of another project and no address of its own', async () => {
  for (const name of ['film.js', 'film.html']) {
    const url = new URL(`../plugins/asocialmedia-tools/skills/write-es-builder-posts/film/${name}`, import.meta.url);
    assert.doesNotMatch(await readFile(url, 'utf8'), /TOOLBELT|kloubi-l\.ink|icon\.png/i);
  }
});

test('stills and render need one folder, and stills wants numbers', async () => {
  const context = await createContext();
  const wrong = [['stills'], ['render'], ['render', 'a', 'b'], ['stills', context.folder, '--at', '1,x']];
  for (const args of wrong) {
    let output = '';
    assert.equal(await main(args, { ...context, write: (chunk) => (output += chunk) }), 1);
    assert.equal(JSON.parse(output).code, 'usage');
  }
});
