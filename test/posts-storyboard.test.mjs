// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import vm from 'node:vm';

import { buildFilm, checkStoryboard, PICTURES } from '../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/scripts/lib/storyboard.mjs';

const GOOD = JSON.parse(await readFile(new URL('fixtures/storyboard.json', import.meta.url), 'utf8'));

// A made-up recording, in milliseconds as in rec.json.
const SHOP = {
  window: { width: 960, height: 540 },
  end: 40_000,
  cuts: [{ from: 7500, to: 8500 }],
  frames: [
    { file: '/tmp/shop/00000.jpg', at: 20 },
    { file: '/tmp/shop/00001.jpg', at: 1500 },
  ],
  events: [
    { t: 2000, type: 'move', from: { x: 576, y: 324 }, to: { x: 100, y: 200 }, ms: 500 },
    { t: 2600, type: 'click', x: 100, y: 200 },
  ],
};
const RECORDINGS = new Map([['shop', SHOP]]);
const [CARD, CLIP] = [2, 3];

// The findings of the good storyboard after one change.
function findingsAfter(change) {
  const storyboard = structuredClone(GOOD);
  change(storyboard.scenes, storyboard);
  return checkStoryboard(storyboard, RECORDINGS);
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
    assert.deepEqual(checkStoryboard(GOOD, RECORDINGS), []);
  });

  test('wants 45 to 60 seconds', () => {
    assert.equal(assertFinding((scenes) => (scenes[0].seconds = 14.5), 'scenes', 'length').value, 60.5);
    assertFinding((scenes) => (scenes[6].parts[0].speed = 4), 'scenes', 'length');
    assert.deepEqual(findingsAfter((scenes) => (scenes[0].seconds = 14)), []);
  });

  test('wants a hook first, an end last, and two or three clips', () => {
    assertFinding((scenes) => scenes.shift(), 'scenes[0].type', 'order');
    assertFinding((scenes) => scenes.pop(), 'scenes[6].type', 'order');
    assertFinding((scenes) => scenes.splice(5, 2), 'scenes', 'clips');
    assertFinding((scenes) => scenes.splice(6, 0, scenes[6]), 'scenes', 'clips');
  });

  test('names unknown types, colors, pictures and recordings', () => {
    assertFinding((scenes) => (scenes[1].type = 'wall'), 'scenes[1].type', 'unknown');
    assertFinding((scenes) => (scenes[CARD].background = 'pink'), 'scenes[2].background', 'unknown');
    assertFinding((scenes) => (scenes[CARD].picture = 'cat'), 'scenes[2].picture', 'unknown');
    assertFinding((scenes) => (scenes[CLIP].recording = 'cat'), 'scenes[3].recording', 'unknown');
    // These names exist in every object.
    assertFinding((scenes) => (scenes[1].type = 'toString'), 'scenes[1].type', 'unknown');
  });

  test('wants the line about the replayed agent when a recording has an agent', () => {
    const findingsWith = (recording, replayed) => {
      const storyboard = structuredClone(GOOD);
      storyboard.scenes.at(-1).replayed = replayed;
      return checkStoryboard(storyboard, new Map([['shop', { ...SHOP, ...recording }]]));
    };
    for (const replayed of [undefined, false]) {
      const [finding, ...more] = findingsWith({ hasAgent: true }, replayed);
      assert.equal(finding.rule, 'replayed');
      assert.match(finding.message, /^scenes\[7\]\.replayed: /);
      assert.deepEqual(more, []);
      assert.deepEqual(findingsWith({ hasAgent: false }, replayed), []);
      // An old recording does not say it.
      assert.deepEqual(findingsWith({}, replayed), []);
    }
    assert.deepEqual(findingsWith({ hasAgent: true }, true), []);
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
      assertFinding((scenes) => (scenes[CARD].picture = { svg }), 'scenes[2].picture.svg', 'svg');
    }
  });

  test('names missing and wrong fields', () => {
    assertFinding((_, storyboard) => (storyboard.tag = 'main'), 'tag', 'field');
    assertFinding((_, storyboard) => delete storyboard.scenes, 'scenes', 'field');
    assertFinding((scenes) => delete scenes[0].seconds, 'scenes[0].seconds', 'field');
    assertFinding((scenes) => delete scenes[0].messages, 'scenes[0].messages', 'field');
    assertFinding((scenes) => (scenes[0].messages[1].side = 'top'), 'scenes[0].messages[1].side', 'field');
    assertFinding((scenes) => (scenes[CLIP].parts = []), 'scenes[3].parts', 'field');
    assertFinding((scenes) => (scenes[CLIP].parts[0].to = 1), 'scenes[3].parts[0].to', 'field');
    assertFinding((scenes) => (scenes[CLIP].parts[0].speed = 0), 'scenes[3].parts[0].speed', 'field');
    assertFinding((scenes) => (scenes[CLIP].captions = undefined), 'scenes[3].captions', 'field');
    assertFinding((scenes) => (scenes[CLIP].camera[1].zoom = 0.8), 'scenes[3].camera[1].zoom', 'field');
    assertFinding((scenes) => (scenes[CLIP].camera[1].x = 1200), 'scenes[3].camera[1].x', 'field');
  });

  test('wants parts, captions, camera and messages in the order of time', () => {
    assertFinding((scenes) => scenes[CLIP].parts.reverse(), 'scenes[3].parts[1].from', 'order');
    assertFinding((scenes) => scenes[CLIP].captions.reverse(), 'scenes[3].captions[1].at', 'order');
    assertFinding((scenes) => scenes[CLIP].camera.reverse(), 'scenes[3].camera[1].at', 'order');
    assertFinding((scenes) => scenes[0].messages.reverse(), 'scenes[0].messages[1].at', 'order');
  });

  test('wants numbers for the camera', () => {
    for (const [key, text] of [['zoom', '1.3'], ['x', '480'], ['y', '270']]) {
      for (const value of [text, null]) {
        assertFinding((scenes) => (scenes[CLIP].camera[1][key] = value), `scenes[3].camera[1].${key}`, 'field');
      }
    }
  });

  test('names a camera or caption time after the last part', () => {
    const findings = findingsAfter((scenes) => (scenes[CLIP].captions[1].at = 20));
    assert.deepEqual(findings.map(({ rule, value }) => [rule, value]), [['after-parts', 20]]);
    assert.equal(
      findings[0].message,
      'scenes[3].captions[1].at: This time is after the last part, which ends at 15 seconds. Use seconds in the recording.',
    );
    // Milliseconds instead of seconds.
    assertFinding((scenes) => (scenes[CLIP].camera[1].at = 4800), 'scenes[3].camera[1].at', 'after-parts');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CLIP].camera[1].at = 15)), []);
  });

  test('names unknown fields with the allowed names', () => {
    const { message } = assertFinding((scenes) => {
      delete scenes[7].replayed;
      scenes[7].replay = true;
    }, 'scenes[7].replay', 'unknown-field');
    assert.match(message, /type, seconds, text, replayed/);
    const places = {
      'scenes[0].colour': (scenes) => (scenes[0].colour = 'blue'),
      'scenes[1].title': (scenes) => (scenes[1].title = 'x'),
      'scenes[2].color': (scenes) => (scenes[CARD].color = 'blue'),
      'scenes[3].seconds': (scenes) => (scenes[CLIP].seconds = 5),
      'scenes[0].messages[0].time': (scenes) => (scenes[0].messages[0].time = 1),
      'scenes[3].parts[0].start': (scenes) => (scenes[CLIP].parts[0].start = 1),
      'scenes[3].camera[0].scale': (scenes) => (scenes[CLIP].camera[0].scale = 2),
      'scenes[3].captions[0].until': (scenes) => (scenes[CLIP].captions[0].until = 2),
    };
    for (const [place, change] of Object.entries(places)) assertFinding(change, place, 'unknown-field');
  });

  test('names a part after the end of the recording', () => {
    const { message } = assertFinding(
      (scenes) => (scenes[6].parts[0].to = 40.1),
      'scenes[6].parts[0].to',
      'recording-end',
    );
    assert.match(message, /\bshop\b.* 40\b/);
  });

  test('names a part that touches a cut, with the times of the cut', () => {
    const { message } = assertFinding(
      (scenes) => (scenes[CLIP].parts[0].to = 7.6),
      'scenes[3].parts[0]',
      'cut',
    );
    assert.match(message, /\bshop\b.*7\.5.*8\.5/);
    // The borders of the cut are visible time.
    const borders = (scenes) => {
      scenes[CLIP].parts[0].to = 7.5;
      scenes[CLIP].parts[1].from = 8.5;
    };
    assert.deepEqual(findingsAfter(borders), []);
  });

  test('wants enough time to read a text', () => {
    // 8 words need 3.2 seconds.
    assertFinding((scenes) => (scenes[CARD].seconds = 3.1), 'scenes[2].text', 'read-time');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CARD].seconds = 3.2)), []);
    // The second caption starts 1 second before the end of the clip.
    assertFinding((scenes) => (scenes[CLIP].captions[1].at = 14), 'scenes[3].captions[1].text', 'read-time');
    // The next caption ends the first one after 1.4 seconds.
    assertFinding((scenes) => (scenes[CLIP].captions[1].at = 2.4), 'scenes[3].captions[0].text', 'read-time');
    assertFinding((scenes) => (scenes[0].messages[1].at = 2.6), 'scenes[0].messages[1].text', 'read-time');
  });

  test('names texts that do not fit into the picture', () => {
    const long = 'x'.repeat(200);
    assertFinding((scenes) => (scenes[CLIP].captions[0].text = 'x'.repeat(35)), 'scenes[3].captions[0].text', 'text-length');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CLIP].captions[0].text = 'x'.repeat(34))), []);
    assertFinding((scenes) => (scenes[CARD].title[1] = 'x'.repeat(15)), 'scenes[2].title[1]', 'text-length');
    assert.deepEqual(findingsAfter((scenes) => (scenes[CARD].title[1] = 'x'.repeat(14))), []);
    assertFinding((scenes) => scenes[CARD].title.push('now.'), 'scenes[2].title', 'text-length');
    assertFinding((scenes) => (scenes[CLIP].label = long), 'scenes[3].label', 'text-length');
    assertFinding((scenes) => (scenes[CARD].text = long), 'scenes[2].text', 'text-length');
    assertFinding((scenes) => (scenes[0].messages[0].text = long), 'scenes[0].messages[0].text', 'text-length');
    assertFinding((scenes) => (scenes[1].text = long), 'scenes[1].text', 'text-length');
    assertFinding((scenes) => (scenes[7].text = long), 'scenes[7].text', 'text-length');
  });
});

describe('buildFilm', () => {
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

  test('adds the scenes up', () => {
    const film = buildFilm(GOOD, RECORDINGS);
    near(film.seconds, 50);
    assert.deepEqual(film.scenes.map(({ start }) => Math.round(start)), [0, 4, 7, 11, 23, 27, 37, 45]);
    near(film.scenes[5].seconds, 10);
  });

  test('gives captions and camera the time in the film', () => {
    const storyboard = structuredClone(GOOD);
    Object.assign(storyboard.scenes[CLIP], {
      parts: [{ from: 1, to: 3, speed: 2 }, { from: 5, to: 9, speed: 2 }],
      captions: [{ at: 1, text: 'a' }, { at: 4, text: 'b' }, { at: 6, text: 'c' }],
      camera: [{ at: 0, x: 1, y: 2, zoom: 1 }, { at: 6, x: 3, y: 4, zoom: 2 }],
    });
    const clip = buildFilm(storyboard, RECORDINGS).scenes[CLIP];
    near(clip.seconds, 3);
    // The clip starts at 11. The first part takes 1 second. 4 is between the parts.
    assert.deepEqual(clip.captions.map(({ at }) => at), [11, 12, 12.5]);
    assert.deepEqual(clip.camera, [{ at: 11, x: 1, y: 2, zoom: 1 }, { at: 12.5, x: 3, y: 4, zoom: 2 }]);
    assert.deepEqual(clip.parts.map(({ start }) => start), [11, 12]);
  });

  test('changes the milliseconds of the recording into seconds', () => {
    const { window, frames, events } = buildFilm(GOOD, RECORDINGS).scenes[CLIP];
    assert.deepEqual(window, { width: 960, height: 540 });
    assert.deepEqual(frames, [
      { url: 'file:///tmp/shop/00000.jpg', at: 0.02 },
      { url: 'file:///tmp/shop/00001.jpg', at: 1.5 },
    ]);
    assert.deepEqual(events, [
      { type: 'move', at: 2, seconds: 0.5, from: { x: 576, y: 324 }, to: { x: 100, y: 200 } },
      { type: 'click', at: 2.6, x: 100, y: 200 },
    ]);
  });

  test('gives a clip the color of the card before it, or blue', () => {
    const storyboard = structuredClone(GOOD);
    storyboard.scenes.splice(CARD, 1);
    const { scenes } = buildFilm(storyboard, RECORDINGS);
    const colors = scenes.filter(({ type }) => type === 'clip').map((scene) => scene.colors);
    const green = { background: '#00d68f', text: '#101014' };
    assert.deepEqual(colors, [{ background: '#2d81ff', text: '#ffffff' }, green, green]);
  });
});

test('the film page has each picture of the list', async () => {
  const url = new URL('../plugins/asocialmedia-tools/skills/write-aitoolbelt-posts/film/pictures.js', import.meta.url);
  const context = { window: {} };
  vm.runInNewContext(await readFile(url, 'utf8'), context);
  assert.deepEqual(Object.keys(context.window.pictures).sort(), [...PICTURES].sort());
  // The own shapes of the kit follow the same rules as the shapes of a storyboard.
  for (const svg of Object.values(context.window.pictures)) {
    assert.deepEqual(findingsAfter((scenes) => (scenes[CARD].picture = { svg })), []);
  }
});
