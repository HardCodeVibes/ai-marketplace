// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The checks of storyboard.json, and the timeline of the film.
// Times in parts, camera and captions are seconds in the recording. The film has its own time.

import { pathToFileURL } from 'node:url';

import { collectCredits, endNotes } from './credits.mjs';
import { parseTag } from './range.mjs';
import { finding } from './texts.mjs';

export const STORYBOARD = 'storyboard.json';
export const MIN_SECONDS = 30;
export const MAX_SECONDS = 60;

const DARK = '#101014';
const COLORS = {
  blue: { background: '#2d81ff', text: '#ffffff' },
  red: { background: '#e5484d', text: '#ffffff' },
  orange: { background: '#ff5c39', text: DARK },
  yellow: { background: '#ffd23f', text: DARK },
  green: { background: '#00d68f', text: DARK },
  purple: { background: '#9b72ff', text: DARK },
  black: { background: DARK, text: '#f2f1ee' },
};

// film/pictures.js draws them.
export const PICTURES = [
  ...['tv', 'phone', 'gamepad'],
  ...['lock', 'designs', 'board', 'checklist', 'chart', 'form', 'tools', 'api', 'chat'],
];

// The scene of es-builder that shows EmulationStation and a game. Each film has it.
const TV = 'tv';
// The film starts with these scenes. After them come the changes, and then the end.
const START = ['hook', 'logo', 'clip', 'card'];
const MAX_CHANGES = 3;
// The end card has the credits in small print.
const MIN_END_SECONDS = 6;

// The limits in characters are measured with the fonts of the film. The film page makes a text
// with many wide letters a little smaller.
const LIMITS = { message: 36, logo: 46, title: 14, card: 90, label: 16, caption: 34, end: 44 };
const MAX_MESSAGES = 4;
const MAX_TITLE_LINES = 2;
// The recordings have two pixels for each point of the window. More zoom is not sharp.
const MAX_ZOOM = 3;

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isPositive = (value) => Number.isFinite(value) && value > 0;
const isTime = (value) => Number.isFinite(value) && value >= 0;
const toSeconds = (ms) => ms / 1000;

// The names of all fields. A wrong name would have no effect in the film, and nobody would see it.
const FIELDS = {
  hook: ['type', 'seconds', 'background', 'messages'],
  logo: ['type', 'seconds', 'text'],
  card: ['type', 'seconds', 'background', 'title', 'text', 'picture'],
  clip: ['type', 'recording', 'label', 'parts', 'camera', 'captions'],
  end: ['type', 'seconds', 'text'],
  messages: ['side', 'text', 'at'],
  parts: ['from', 'to', 'speed'],
  camera: ['at', 'x', 'y', 'zoom'],
  captions: ['at', 'text'],
};
const LISTS = ['messages', 'parts', 'camera', 'captions'];

// The film cannot be calculated after a finding with one of these rules.
const BLOCKING = ['field', 'unknown', 'credits'];

export function checkStoryboard(storyboard, recordings, config) {
  const findings = [];
  const add = (place, rule, text, value) =>
    findings.push(finding(STORYBOARD, rule, `${place}: ${text}`, value));

  if (!parseTag(storyboard?.tag ?? '')) add('tag', 'field', 'Give a git tag such as webui-v1.2.3.');
  const scenes = storyboard?.scenes;
  if (!Array.isArray(scenes) || scenes.length === 0) {
    add('scenes', 'field', 'Give a list of scenes.');
    return findings;
  }
  scenes.forEach((scene, index) => {
    const place = `scenes[${index}]`;
    if (!Object.hasOwn(SCENES, scene?.type ?? '')) {
      add(`${place}.type`, 'unknown', `Use one of ${Object.keys(SCENES).join(', ')}.`, scene?.type);
      return;
    }
    checkFields(add, place, scene);
    if (scene.type !== 'clip') checkSeconds(add, place, scene);
    SCENES[scene.type](add, place, scene, recordings);
  });

  checkOrder(add, scenes);
  checkChanges(add, scenes);

  if (findings.some(({ rule }) => BLOCKING.includes(rule))) return findings;
  checkTimes(add, storyboard, buildFilm(storyboard, recordings, config));
  return findings;
}

// People who do not know EmuStation Builder first see what it is.
function checkOrder(add, scenes) {
  const last = scenes.length - 1;
  if (scenes[last]?.type !== 'end') add(`scenes[${last}].type`, 'order', 'The last scene must be an end.');
  scenes.slice(0, last).forEach((scene, index) => {
    const place = `scenes[${index}]`;
    const wanted = START[index];
    if (index === START.indexOf('clip')) {
      if (scene?.recording === TV) return;
      add(`${place}.recording`, 'order', `The third scene must be a clip with the recording ${TV}.`, scene?.recording);
    } else if (wanted && scene?.type !== wanted) {
      add(`${place}.type`, 'order', `Scene ${index + 1} must be a ${wanted}.`, scene?.type);
    } else if (!wanted && !['card', 'clip'].includes(scene?.type)) {
      add(`${place}.type`, 'order', 'Use only cards and clips between the first card and the end.', scene?.type);
    }
  });
}

function checkChanges(add, scenes) {
  const count = (wanted) => scenes.slice(START.indexOf('card')).filter((scene) => scene?.type === wanted).length;
  for (const type of ['card', 'clip']) {
    const found = count(type);
    if (found >= 1 && found <= MAX_CHANGES) continue;
    add('scenes', 'changes', `After the TV clip, use one to three scenes of the type ${type}.`, found);
  }
}

// The checks of one scene, by type.
const SCENES = {
  hook(add, place, scene) {
    checkColor(add, place, scene);
    if (!checkList(add, `${place}.messages`, scene.messages)) return;
    if (scene.messages.length > MAX_MESSAGES) {
      add(`${place}.messages`, 'text-length', `Use at most ${MAX_MESSAGES} messages.`, scene.messages.length);
    }
    scene.messages.forEach((message, index) => {
      const entry = `${place}.messages[${index}]`;
      if (!['left', 'right'].includes(message?.side)) {
        add(`${entry}.side`, 'field', 'Use left or right.', message?.side);
      }
      checkText(add, `${entry}.text`, message?.text, LIMITS.message);
    });
    checkMoments(add, `${place}.messages`, scene.messages);
  },

  logo(add, place, scene) {
    checkText(add, `${place}.text`, scene.text, LIMITS.logo);
  },

  card(add, place, scene) {
    checkColor(add, place, scene);
    if (checkList(add, `${place}.title`, scene.title)) {
      if (scene.title.length > MAX_TITLE_LINES) {
        add(`${place}.title`, 'text-length', `Use at most ${MAX_TITLE_LINES} lines.`, scene.title.length);
      }
      scene.title.forEach((line, index) =>
        checkText(add, `${place}.title[${index}]`, line, LIMITS.title),
      );
    }
    checkText(add, `${place}.text`, scene.text, LIMITS.card);
    checkPicture(add, `${place}.picture`, scene.picture);
  },

  clip(add, place, scene, recordings) {
    checkText(add, `${place}.label`, scene.label, LIMITS.label);
    const recording = recordings.get(scene.recording);
    if (!recording) {
      const text = 'There is no such recording for this tag. Use the command record first.';
      add(`${place}.recording`, 'unknown', text, scene.recording);
    } else if (!Array.isArray(recording.works) || !Array.isArray(recording.replayed)) {
      const text = 'This recording does not say what it shows. Record it again.';
      add(`${place}.recording`, 'credits', text, scene.recording);
    }
    if (checkList(add, `${place}.parts`, scene.parts)) {
      scene.parts.forEach((part, index) =>
        checkPart(add, `${place}.parts[${index}]`, part, {
          before: scene.parts[index - 1],
          id: scene.recording,
          recording,
        }),
      );
    }
    if (checkList(add, `${place}.camera`, scene.camera)) {
      checkMoments(add, `${place}.camera`, scene.camera);
      checkAfterParts(add, `${place}.camera`, scene.camera, scene.parts);
      scene.camera.forEach((move, index) =>
        checkMove(add, `${place}.camera[${index}]`, move, recording?.window),
      );
    }
    if (checkList(add, `${place}.captions`, scene.captions)) {
      checkMoments(add, `${place}.captions`, scene.captions);
      checkAfterParts(add, `${place}.captions`, scene.captions, scene.parts);
      scene.captions.forEach((caption, index) =>
        checkText(add, `${place}.captions[${index}].text`, caption?.text, LIMITS.caption),
      );
    }
  },

  end(add, place, scene) {
    checkText(add, `${place}.text`, scene.text, LIMITS.end);
    if (isPositive(scene.seconds) && scene.seconds < MIN_END_SECONDS) {
      const text = `The credits need at least ${MIN_END_SECONDS} seconds.`;
      add(`${place}.seconds`, 'end-time', text, scene.seconds);
    }
  },
};

function checkFields(add, place, scene) {
  const check = (at, entry, names) => {
    if (typeof entry !== 'object' || entry === null) return;
    for (const name of Object.keys(entry).filter((key) => !names.includes(key))) {
      add(`${at}.${name}`, 'unknown-field', `There is no such field. Use only ${names.join(', ')}.`);
    }
  };
  check(place, scene, FIELDS[scene.type]);
  for (const list of LISTS.filter((name) => FIELDS[scene.type].includes(name))) {
    if (!Array.isArray(scene[list])) continue;
    scene[list].forEach((entry, index) => check(`${place}.${list}[${index}]`, entry, FIELDS[list]));
  }
}

function checkSeconds(add, place, { seconds }) {
  if (!isPositive(seconds)) add(`${place}.seconds`, 'field', 'Give a number of seconds.', seconds);
}

function checkColor(add, place, { background }) {
  if (Object.hasOwn(COLORS, background ?? '')) return;
  const text = `Use one of ${Object.keys(COLORS).join(', ')}.`;
  add(`${place}.background`, 'unknown', text, background);
}

function checkList(add, place, list) {
  if (Array.isArray(list) && list.length > 0) return true;
  add(place, 'field', 'Give a list with one entry or more.');
  return false;
}

function checkText(add, place, text, limit) {
  if (!isText(text)) add(place, 'field', 'Give a text.', text);
  else if (text.length > limit) {
    add(place, 'text-length', `This text does not fit. The limit is ${limit} characters.`, text.length);
  }
}

// Each entry has a time, and none comes before the entry above it.
function checkMoments(add, place, entries) {
  entries.forEach((entry, index) => {
    const at = `${place}[${index}].at`;
    if (!isTime(entry?.at)) add(at, 'field', 'Give a time in seconds.', entry?.at);
    else if (entry.at < entries[index - 1]?.at) {
      add(at, 'order', 'This time is before the time of the entry above.', entry.at);
    }
  });
}

const isAfterParts = (at, parts) => at > parts?.at?.(-1)?.to;

// Such an entry would never be visible.
function checkAfterParts(add, place, entries, parts) {
  entries.forEach((entry, index) => {
    if (!isAfterParts(entry?.at, parts)) return;
    const text = `This time is after the last part, which ends at ${parts.at(-1).to} seconds. Use seconds in the recording.`;
    add(`${place}[${index}].at`, 'after-parts', text, entry.at);
  });
}

function checkPart(add, place, part, { before, id, recording }) {
  const { from, to, speed } = part ?? {};
  if (!isPositive(speed)) add(`${place}.speed`, 'field', 'Give a number above 0.', speed);
  if (!isTime(from)) add(`${place}.from`, 'field', 'Give a time in seconds.', from);
  if (!Number.isFinite(to) || to <= from) {
    add(`${place}.to`, 'field', 'Give a time in seconds after "from".', to);
    return;
  }
  if (from < before?.to) {
    add(`${place}.from`, 'order', 'This part starts before the end of the part above.', from);
  }
  if (!recording) return;
  if (recording.isGame && isPositive(speed) && speed !== 1) {
    add(`${place}.speed`, 'game-speed', 'A game must run at its normal speed. Use 1.', speed);
  }
  const end = toSeconds(recording.end);
  if (to > end) {
    add(`${place}.to`, 'recording-end', `The recording ${id} ends at ${end} seconds.`, to);
  }
}

function checkMove(add, place, move, window) {
  const isIn = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
  if (!isIn(move?.zoom, 1, MAX_ZOOM)) {
    add(`${place}.zoom`, 'field', `Give a number from 1 to ${MAX_ZOOM}.`, move?.zoom);
  }
  if (!window) return;
  for (const [key, size] of [['x', window.width], ['y', window.height]]) {
    if (isIn(move?.[key], 0, size)) continue;
    add(`${place}.${key}`, 'field', `Give a place in the window, from 0 to ${size}.`, move?.[key]);
  }
}

function checkPicture(add, place, picture) {
  if (typeof picture === 'object' && picture !== null) {
    if (isSimpleSvg(picture.svg)) return;
    const text = 'Use only the closed elements rect, circle, path and g, without styles, scripts and addresses.';
    add(`${place}.svg`, 'svg', text);
  } else if (!PICTURES.includes(picture)) {
    add(place, 'unknown', `Use one of ${PICTURES.join(', ')}, or an own svg.`, picture);
  }
}

const SVG_NAME =
  '(?:x|y|width|height|rx|ry|cx|cy|r|d|fill|fill-rule|opacity|transform|stroke|stroke-width|stroke-linecap|stroke-linejoin)';
const SVG_TAG = new RegExp(
  `\\s*<(?:/(rect|circle|path|g)|(rect|circle|path|g)((?:\\s+${SVG_NAME}\\s*=\\s*(?:"[^"<&:]*"|'[^'<&:]*'))*)\\s*(/?))>\\s*`,
  'y',
);

// Reads the whole text tag by tag. Everything that is not in the pattern is refused.
function isSimpleSvg(svg) {
  if (!isText(svg)) return false;
  const open = [];
  SVG_TAG.lastIndex = 0;
  while (SVG_TAG.lastIndex < svg.length) {
    const match = SVG_TAG.exec(svg);
    if (!match) return false;
    const [, closing, opening, , isClosed] = match;
    if (closing && open.pop() !== closing) return false;
    if (opening && !isClosed) open.push(opening);
  }
  return open.length === 0;
}

const countWords = (text) => text.split(/\s+/).filter(Boolean).length;
// Enough to read a text without haste.
const readSeconds = (text) => Math.max(1.5, 0.4 * countWords(text));
const round = (seconds) => Math.round(seconds * 100) / 100;

function checkTimes(add, storyboard, film) {
  const checkRead = (place, text, seconds) => {
    const wanted = readSeconds(text);
    // Sums of seconds are not exact.
    if (seconds > wanted - 0.001) return;
    const message = `The text is visible for ${round(seconds)} seconds. It needs ${round(wanted)}.`;
    add(place, 'read-time', message, round(seconds));
  };
  film.scenes.forEach((scene, index) => {
    const place = `scenes[${index}]`;
    const end = scene.start + scene.seconds;
    if (scene.type === 'hook') {
      const last = scene.messages.length - 1;
      const { at, text } = scene.messages[last];
      checkRead(`${place}.messages[${last}].text`, text, scene.seconds - at);
    }
    if (scene.type === 'card') {
      checkRead(`${place}.text`, [...scene.title, scene.text].join(' '), scene.seconds);
    }
    if (scene.type === 'clip') {
      const { captions, parts } = storyboard.scenes[index];
      scene.captions.forEach(({ at, text }, number) => {
        // This caption already has a finding.
        if (isAfterParts(captions[number].at, parts)) return;
        const until = scene.captions[number + 1]?.at ?? end;
        checkRead(`${place}.captions[${number}].text`, text, until - at);
      });
    }
  });
  const seconds = round(film.seconds);
  if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
    const text = `The film has ${seconds} seconds. It must have ${MIN_SECONDS} to ${MAX_SECONDS}.`;
    add('scenes', 'length', text, seconds);
  }
}

// Adds the time in the film and the colors to each scene. The film page only draws this.
export function buildFilm(storyboard, recordings, config) {
  let start = 0;
  // A clip has the color of the card before it. The TV clip has no card.
  let colors = COLORS.red;
  const scenes = storyboard.scenes.map((scene) => {
    if (scene.type === 'card') colors = COLORS[scene.background];
    const built =
      scene.type === 'clip'
        ? { ...buildClip(scene, start, recordings.get(scene.recording)), colors }
        : { ...scene, start, colors: COLORS[scene.background] };
    if (scene.type === 'end') {
      built.notes = endNotes(collectCredits(usedRecordings(storyboard, recordings), config));
      built.links = config.videoLinks;
    }
    start += built.seconds;
    return built;
  });
  return { seconds: start, scenes };
}

// Gives the recordings that the film shows, by name.
export const usedRecordings = ({ scenes }, recordings) =>
  new Map(
    scenes
      .filter(({ type }) => type === 'clip')
      .map(({ recording }) => [recording, recordings.get(recording)]),
  );

function buildClip(scene, start, { window, frames }) {
  let end = start;
  const parts = scene.parts.map((part) => {
    const built = { ...part, start: end };
    end += (part.to - part.from) / part.speed;
    return built;
  });
  // A time between two parts is the start of the next part.
  const inFilm = (at) => {
    const part = parts.find(({ to }) => at <= to);
    return part ? part.start + Math.max(0, at - part.from) / part.speed : end;
  };
  const move = (entry) => ({ ...entry, at: inFilm(entry.at) });
  return {
    ...scene,
    start,
    seconds: end - start,
    parts,
    camera: scene.camera.map(move),
    captions: scene.captions.map(move),
    window,
    // The parts keep the time of the recording, so the frames keep it, too. But in seconds.
    frames: frames.map(({ file, at }) => ({ url: pathToFileURL(file).href, at: toSeconds(at) })),
  };
}
