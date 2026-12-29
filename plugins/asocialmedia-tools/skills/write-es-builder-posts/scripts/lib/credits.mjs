// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The credits of a video. They come from config.json and from the recordings, so nobody can forget them.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const FACTS = 'facts.md';
const [START, END] = ['<!-- credits:start -->', '<!-- credits:end -->'];
const VIDEO_LICENSE = 'CC BY-NC-SA 4.0';
const LICENSE_PAGE = 'creativecommons.org/licenses/by-nc-sa/4.0';

// recordings is a map with the used recordings. Gives each work and each replayed part once.
export function collectCredits(recordings, config) {
  const used = [...recordings.values()];
  const names = new Set(used.flatMap(({ works }) => works));
  return {
    works: Object.entries(config.works)
      .filter(([name]) => names.has(name))
      .map(([, work]) => work),
    replayed: [...new Set(used.flatMap(({ replayed }) => replayed))],
  };
}

const describe = ({ title, author, changed }) => `${title} by ${author}${changed ? `, ${changed}` : ''}`;

function recordedNote(replayed) {
  const note = 'Recorded on a computer, not on a Raspberry Pi. Waiting times are cut.';
  return replayed.length > 0 ? `${note} Replayed: ${replayed.join(', ')}.` : note;
}

// The small print of the end card.
export function endNotes({ works, replayed }) {
  const lineOf = (name, kind) => {
    const list = works.filter((work) => work.kind === kind);
    return list.length > 0 ? [`${name}: ${list.map(describe).join(', ')}.`] : [];
  };
  return [
    recordedNote(replayed),
    ...lineOf('Theme', 'theme'),
    ...lineOf('Games', 'game'),
    `This video: ${VIDEO_LICENSE}, ${LICENSE_PAGE}. The games keep their own licenses.`,
  ];
}

// The same for facts.md, with all licenses and links.
export function creditsMarkdown({ works, replayed }) {
  return [
    '## Credits of the video',
    '',
    `The video has the license ${VIDEO_LICENSE} (https://${LICENSE_PAGE}/). The games keep their own licenses.`,
    'Do not use the video for paid ads.',
    '',
    ...works.map((work) => `- ${describe(work)}. License: ${work.license}. ${work.url}`),
    '',
    recordedNote(replayed),
  ].join('\n');
}

async function readFacts(folder) {
  try {
    return await readFile(join(folder, FACTS), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

const blockOf = (markdown) => `${START}\n${markdown}\n${END}`;

export const hasCredits = async (folder, markdown) => (await readFacts(folder)).includes(blockOf(markdown));

// Replaces the credits in facts.md, or adds them at the end.
export async function writeCredits(folder, markdown) {
  const text = await readFacts(folder);
  const [start, end] = [text.indexOf(START), text.indexOf(END)];
  const block = blockOf(markdown);
  const next =
    start >= 0 && end > start
      ? text.slice(0, start) + block + text.slice(end + END.length)
      : `${text.trimEnd()}${text.trim() ? '\n\n' : ''}${block}\n`;
  await writeFile(join(folder, FACTS), next);
}
