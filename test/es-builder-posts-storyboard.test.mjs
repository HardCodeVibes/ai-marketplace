// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import vm from 'node:vm';

import { loadConfig } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/base.mjs';
import { collectCredits, creditsMarkdown, endNotes, hasCredits, writeCredits } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/credits.mjs';
import { buildFilm, checkStoryboard, PICTURES } from '../plugins/asocialmedia-tools/skills/write-es-builder-posts/scripts/lib/storyboard.mjs';

const GOOD = JSON.parse(await readFile(new URL('fixtures/es-builder-storyboard.json', import.meta.url), 'utf8'));

const config = await loadConfig();

// A made-up recording, in milliseconds as in rec.json.
const UPLOAD = {
  window: { width: 1088, height: 680 },
  end: 40_000,
  frames: [
    { file: '/tmp/upload/00000.jpg', at: 20 },
    { file: '/tmp/upload/00001.jpg', at: 1500 },
  ],
  isGame: false,
  works: ['thwaite', 'libbet'],
  replayed: [],
};
const TV = {
  ...UPLOAD,
  window: { width: 1280, height: 720 },
  isGame: true,
  works: ['epicnoir', 'nova', 'thwaite'],
};
const RECORDINGS = new Map([['tv', TV], ['upload', UPLOAD]]);
const [TV_CLIP, CARD, CLIP, LAST_CLIP, END] = [2, 3, 4, 6, 7];

// The findings of the good storyboard after one change.
function findingsAfter(change) {
  const storyboard = structuredClone(GOOD);
  change(storyboard.scenes, storyboard);
  return checkStoryboard(storyboard, RECORDINGS, config);
}

function assertFinding(change, place, rule) {
  const findings = findingsAfter(change);
  const found = findings.find((f) => f.rule === rule && f.message.startsWith(`${place}: `));
  assert.ok(found, `no ${rule} at ${place} in ${JSON.stringify(findings)}`);
  assert.equal(found.file, 'storyboard.json');
  return found;
}

describe('checkStoryboard', () => {
  test('accepts the good storyboard', () => {
    assert.deepEqual(checkStoryboard(GOOD, RECORDINGS, config), []);
  });

  test('wants 30 to 60 seconds', () => {
    assert.equal(assertFinding((scenes) => (scenes[0].seconds = 15.5), 'scenes', 'length').value, 60.5);
    assert.deepEqual(findingsAfter((scenes) => (scenes[0].seconds = 15)), []);
    // Without the last card and clip, the film has 35 seconds.
    const short = (seconds) => (scenes) => {
      scenes.splice(CARD + 2, 2);
      scenes[CLIP].parts[0].to -= 2.5;
      scenes[CLIP].parts[1].to -= 32.5 - seconds;
    };
    assert.deepEqual(findingsAfter(short(30)), []);
    assertFinding(short(29.8), 'scenes', 'length');
  });

  test('wants hook, logo and TV clip first, then a card, and an end last', () => {
    assertFinding((scenes) => scenes.shift(), 'scenes[0].type', 'order');
    assertFinding((scenes) => scenes.splice(1, 1), 'scenes[1].type', 'order');
    assertFinding((scenes) => scenes.splice(TV_CLIP, 1), 'scenes[2].recording', 'order');
    assertFinding((scenes) => (scenes[TV_CLIP].recording = 'upload'), 'scenes[2].recording', 'order');
    assertFinding((scenes) => scenes.splice(CARD, 1), 'scenes[3].type', 'order');
    assertFinding((scenes) => scenes.pop(), 'scenes[6].type', 'order');
    assertFinding((scenes) => scenes.splice(5, 0, scenes[1]), 'scenes[5].type', 'order');
  });

  test('wants one to three changes', () => {
    assertFinding((scenes) => scenes.splice(CARD, 4), 'scenes', 'changes');
    assertFinding((scenes) => scenes.splice(CARD, 0, scenes[CARD], scenes[CARD]), 'scenes', 'changes');
    assertFinding((scenes) => scenes.splice(CLIP, 0, scenes[CLIP], scenes[CLIP]), 'scenes', 'changes');
    // A card without a clip is fine, but one change needs a clip.
    const rules = (change) => findingsAfter(change).map(({ rule }) => rule);
    assert.ok(!rules((scenes) => scenes.splice(LAST_CLIP, 1)).includes('changes'));
    assert.ok(rules((scenes) => [scenes.splice(LAST_CLIP, 1), scenes.splice(CLIP, 1)]).includes('changes'));
  });

  test('shows games only at normal speed', () => {
    assertFinding((scenes) => (scenes[TV_CLIP].parts[0].speed = 1.5), 'scenes[2].parts[0].speed', 'game-speed');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CLIP].parts[0].speed = 1.5)), []);
  });

  test('gives the end card enough time for its small print', () => {
    assertFinding((scenes) => (scenes[END].seconds = 5.9), 'scenes[7].seconds', 'end-time');
  });

  test('names a recording that does not say what it shows', () => {
    const { works, ...old } = UPLOAD;
    const recordings = new Map([['tv', TV], ['upload', old]]);
    const findings = checkStoryboard(GOOD, recordings, config);
    assert.deepEqual([...new Set(findings.map(({ rule }) => rule))], ['credits']);
  });

  test('names unknown types, colors, pictures and recordings', () => {
    assertFinding((scenes) => (scenes[1].type = 'wall'), 'scenes[1].type', 'unknown');
    assertFinding((scenes) => (scenes[CARD].background = 'pink'), 'scenes[3].background', 'unknown');
    assertFinding((scenes) => (scenes[CARD].picture = 'cat'), 'scenes[3].picture', 'unknown');
    assertFinding((scenes) => (scenes[CLIP].recording = 'cat'), 'scenes[4].recording', 'unknown');
    // These names exist in every object.
    assertFinding((scenes) => (scenes[1].type = 'toString'), 'scenes[1].type', 'unknown');
  });

  test('allows only simple shapes in an own picture', () => {
    const bad = [
      '<script>alert(1)</script>',
      '<rect onclick="alert(1)" width="9" height="9"/>',
      '<path d="M0 0" fill="url(https://example.com/a.svg#a)"/>',
      '<rect style="fill:red" width="9" height="9"/>',
      '<g><rect width="9" height="9"/>',
      'text',
      '',
    ];
    for (const svg of bad) {
      assertFinding((scenes) => (scenes[CARD].picture = { svg }), 'scenes[3].picture.svg', 'svg');
    }
  });

  test('names missing and wrong fields', () => {
    assertFinding((_, storyboard) => (storyboard.tag = 'main'), 'tag', 'field');
    assertFinding((_, storyboard) => delete storyboard.scenes, 'scenes', 'field');
    assertFinding((scenes) => delete scenes[0].seconds, 'scenes[0].seconds', 'field');
    assertFinding((scenes) => delete scenes[0].messages, 'scenes[0].messages', 'field');
    assertFinding((scenes) => (scenes[0].messages[1].side = 'top'), 'scenes[0].messages[1].side', 'field');
    assertFinding((scenes) => (scenes[CLIP].parts = []), 'scenes[4].parts', 'field');
    assertFinding((scenes) => (scenes[CLIP].parts[0].to = 1), 'scenes[4].parts[0].to', 'field');
    assertFinding((scenes) => (scenes[CLIP].parts[0].speed = 0), 'scenes[4].parts[0].speed', 'field');
    assertFinding((scenes) => (scenes[CLIP].captions = undefined), 'scenes[4].captions', 'field');
    assertFinding((scenes) => (scenes[CLIP].camera[1].zoom = 0.8), 'scenes[4].camera[1].zoom', 'field');
    assertFinding((scenes) => (scenes[CLIP].camera[1].x = 1200), 'scenes[4].camera[1].x', 'field');
  });

  test('wants parts, captions, camera and messages in the order of time', () => {
    assertFinding((scenes) => scenes[CLIP].parts.reverse(), 'scenes[4].parts[1].from', 'order');
    assertFinding((scenes) => scenes[CLIP].captions.reverse(), 'scenes[4].captions[1].at', 'order');
    assertFinding((scenes) => scenes[CLIP].camera.reverse(), 'scenes[4].camera[1].at', 'order');
    assertFinding((scenes) => scenes[0].messages.reverse(), 'scenes[0].messages[1].at', 'order');
  });

  test('wants numbers for the camera', () => {
    for (const [key, text] of [['zoom', '1.3'], ['x', '480'], ['y', '270']]) {
      for (const value of [text, null]) {
        assertFinding((scenes) => (scenes[CLIP].camera[1][key] = value), `scenes[4].camera[1].${key}`, 'field');
      }
    }
  });

  test('names a camera or caption time after the last part', () => {
    const findings = findingsAfter((scenes) => (scenes[CLIP].captions[1].at = 20));
    assert.deepEqual(findings.map(({ rule, value }) => [rule, value]), [['after-parts', 20]]);
    assert.equal(
      findings[0].message,
      'scenes[4].captions[1].at: This time is after the last part, which ends at 15 seconds. Use seconds in the recording.',
    );
    // Milliseconds instead of seconds.
    assertFinding((scenes) => (scenes[CLIP].camera[1].at = 4800), 'scenes[4].camera[1].at', 'after-parts');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CLIP].camera[1].at = 15)), []);
  });

  test('names unknown fields with the allowed names', () => {
    const { message } = assertFinding((scenes) => {
      scenes[END].replayed = true;
    }, 'scenes[7].replayed', 'unknown-field');
    assert.match(message, /type, seconds, text\.$/);
    const places = {
      'scenes[0].colour': (scenes) => (scenes[0].colour = 'blue'),
      'scenes[1].title': (scenes) => (scenes[1].title = 'x'),
      'scenes[3].color': (scenes) => (scenes[CARD].color = 'blue'),
      'scenes[4].seconds': (scenes) => (scenes[CLIP].seconds = 5),
      'scenes[0].messages[0].time': (scenes) => (scenes[0].messages[0].time = 1),
      'scenes[4].parts[0].start': (scenes) => (scenes[CLIP].parts[0].start = 1),
      'scenes[4].camera[0].scale': (scenes) => (scenes[CLIP].camera[0].scale = 2),
      'scenes[4].captions[0].until': (scenes) => (scenes[CLIP].captions[0].until = 2),
    };
    for (const [place, change] of Object.entries(places)) assertFinding(change, place, 'unknown-field');
  });

  test('names a part after the end of the recording', () => {
    const { message } = assertFinding(
      (scenes) => (scenes[6].parts[0].to = 40.1),
      'scenes[6].parts[0].to',
      'recording-end',
    );
    assert.match(message, /\bupload\b.* 40\b/);
  });

  test('wants enough time to read a text', () => {
    // 8 words need 3.2 seconds.
    assertFinding((scenes) => (scenes[CARD].seconds = 3.1), 'scenes[3].text', 'read-time');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CARD].seconds = 3.2)), []);
    // The second caption starts 1 second before the end of the clip.
    assertFinding((scenes) => (scenes[CLIP].captions[1].at = 14), 'scenes[4].captions[1].text', 'read-time');
    // The next caption ends the first one after 1.4 seconds.
    assertFinding((scenes) => (scenes[CLIP].captions[1].at = 2.4), 'scenes[4].captions[0].text', 'read-time');
    assertFinding((scenes) => (scenes[0].messages[1].at = 2.6), 'scenes[0].messages[1].text', 'read-time');
  });

  test('names texts that do not fit into the picture', () => {
    const long = 'x'.repeat(200);
    assertFinding((scenes) => (scenes[CLIP].captions[0].text = 'x'.repeat(35)), 'scenes[4].captions[0].text', 'text-length');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CLIP].captions[0].text = 'x'.repeat(34))), []);
    assertFinding((scenes) => (scenes[CARD].title[1] = 'x'.repeat(15)), 'scenes[3].title[1]', 'text-length');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CARD].title[1] = 'x'.repeat(14))), []);
    assertFinding((scenes) => scenes[CARD].title.push('now.'), 'scenes[3].title', 'text-length');
    assertFinding((scenes) => (scenes[CLIP].label = long), 'scenes[4].label', 'text-length');
    assertFinding((scenes) => (scenes[CARD].text = long), 'scenes[3].text', 'text-length');
    assertFinding((scenes) => (scenes[0].messages[0].text = long), 'scenes[0].messages[0].text', 'text-length');
    assertFinding((scenes) => (scenes[1].text = long), 'scenes[1].text', 'text-length');
    assertFinding((scenes) => (scenes[7].text = long), 'scenes[7].text', 'text-length');
  });
});

describe('buildFilm', () => {
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

  test('adds the scenes up', () => {
    const film = buildFilm(GOOD, RECORDINGS, config);
    near(film.seconds, 49);
    assert.deepEqual(film.scenes.map(({ start }) => Math.round(start)), [0, 4, 7, 13, 17, 29, 33, 43]);
    near(film.scenes[LAST_CLIP].seconds, 10);
  });

  test('gives captions and camera the time in the film', () => {
    const storyboard = structuredClone(GOOD);
    Object.assign(storyboard.scenes[CLIP], {
      parts: [{ from: 1, to: 3, speed: 2 }, { from: 5, to: 9, speed: 2 }],
      captions: [{ at: 1, text: 'a' }, { at: 4, text: 'b' }, { at: 6, text: 'c' }],
      camera: [{ at: 0, x: 1, y: 2, zoom: 1 }, { at: 6, x: 3, y: 4, zoom: 2 }],
    });
    const clip = buildFilm(storyboard, RECORDINGS, config).scenes[CLIP];
    near(clip.seconds, 3);
    // The clip starts at 17. The first part takes 1 second. 4 is between the parts.
    assert.deepEqual(clip.captions.map(({ at }) => at), [17, 18, 18.5]);
    assert.deepEqual(clip.camera, [{ at: 17, x: 1, y: 2, zoom: 1 }, { at: 18.5, x: 3, y: 4, zoom: 2 }]);
    assert.deepEqual(clip.parts.map(({ start }) => start), [17, 18]);
  });

  test('changes the milliseconds of the recording into seconds', () => {
    const { window, frames } = buildFilm(GOOD, RECORDINGS, config).scenes[CLIP];
    assert.deepEqual(window, { width: 1088, height: 680 });
    assert.deepEqual(frames, [
      { url: 'file:///tmp/upload/00000.jpg', at: 0.02 },
      { url: 'file:///tmp/upload/00001.jpg', at: 1.5 },
    ]);
  });

  test('gives a clip the color of the card before it, and the TV red', () => {
    const { scenes } = buildFilm(GOOD, RECORDINGS, config);
    const colors = scenes.filter(({ type }) => type === 'clip').map((scene) => scene.colors);
    assert.deepEqual(colors, [
      { background: '#e5484d', text: '#ffffff' },
      { background: '#ff5c39', text: '#101014' },
      { background: '#00d68f', text: '#101014' },
    ]);
  });

  test('gives the end card the credits and the short links', () => {
    const end = buildFilm(GOOD, RECORDINGS, config).scenes[END];
    assert.deepEqual(end.notes, endNotes(collectCredits(RECORDINGS, config)));
    assert.deepEqual(end.links, config.videoLinks);
  });
});

describe('credits', () => {
  const rec = ({ works, replayed }) => ({ works, replayed });
  const temps = [];
  after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

  test('the end card names everything that is seen', () => {
    const recordings = new Map([['tv', rec(config.scenes.tv)], ['controllers', rec(config.scenes.controllers)]]);
    assert.deepEqual(endNotes(collectCredits(recordings, config)), [
      'Recorded on a computer, not on a Raspberry Pi. Waiting times are cut. Replayed: Bluetooth.',
      'Theme: EpicNoir by c64-dev and Chicuelo, backgrounds changed.',
      'Games: Nova the Squirrel by NovaSquirrel, Thwaite by Damian Yerrick.',
      'This video: CC BY-NC-SA 4.0, creativecommons.org/licenses/by-nc-sa/4.0. The games keep their own licenses.',
    ]);
  });

  test('names each work and each replayed part once', () => {
    const { usb, games, upload, tv } = config.scenes;
    const recordings = new Map([['usb', usb], ['games', games], ['upload', upload], ['tv', tv], ['again', usb]]);
    const { works, replayed } = collectCredits(recordings, config);
    assert.deepEqual(works.map(({ title }) => title), ['EpicNoir', 'Nova the Squirrel', 'Thwaite', 'Libbet and the Magic Floor']);
    assert.deepEqual(replayed, ['the USB stick', 'the start of the game']);
  });

  test('says nothing about replayed parts when there are none', () => {
    const [first] = endNotes(collectCredits(new Map([['tv', TV]]), config));
    assert.match(first, /Waiting times are cut\.$/);
  });

  test('facts.md has the license and the link of each work', () => {
    const text = creditsMarkdown(collectCredits(RECORDINGS, config));
    for (const { title, license, url } of Object.values(config.works)) {
      for (const part of [title, license, url]) assert.ok(text.includes(part), part);
    }
    assert.match(text, /Do not use the video for paid ads\./);
  });

  test('facts.md has the credits once, and keeps its other text', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'es-posts-'));
    temps.push(folder);
    const file = join(folder, 'facts.md');
    assert.equal(await hasCredits(folder, 'one'), false);
    await writeCredits(folder, 'one');
    assert.equal(await hasCredits(folder, 'one'), true);

    await writeFile(file, '# Facts\n\nBefore.\n');
    await writeCredits(folder, 'one');
    await writeFile(file, `${await readFile(file, 'utf8')}\nAfter.\n`);
    await writeCredits(folder, "two $&");
    assert.equal(
      await readFile(file, 'utf8'),
      "# Facts\n\nBefore.\n\n<!-- credits:start -->\ntwo $&\n<!-- credits:end -->\n\nAfter.\n",
    );
    assert.equal(await hasCredits(folder, 'one'), false);
  });
});

test('the film page has each picture of the list', async () => {
  const url = new URL('../plugins/asocialmedia-tools/skills/write-es-builder-posts/film/pictures.js', import.meta.url);
  const context = { window: {} };
  vm.runInNewContext(await readFile(url, 'utf8'), context);
  assert.deepEqual(Object.keys(context.window.pictures).sort(), [...PICTURES].sort());
  // The own shapes of the kit follow the same rules as the shapes of a storyboard.
  for (const svg of Object.values(context.window.pictures)) {
    assert.deepEqual(findingsAfter((scenes) => (scenes[CARD].picture = { svg })), []);
  }
});
