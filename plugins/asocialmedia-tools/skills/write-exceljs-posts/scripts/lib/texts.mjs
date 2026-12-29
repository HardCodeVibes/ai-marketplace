// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The checks of the posts: length, addresses, name, hashtags and marks.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The limits of each network are in config.json.
const NETWORKS = {
  linkedin: { file: 'LINKED-IN.md', count: countLinkedIn },
  bluesky: { file: 'BLUE-SKY.md', count: countBluesky },
  mastodon: { file: 'MASTODON.md', count: countMastodon },
};
const ALT_TEXT = 'ALT-TEXT.md';
// The plan of the picture. There is a picture when this file exists.
const PICTURE = 'picture.json';

// An address ends before the punctuation of the sentence.
const ADDRESS = /https?:\/\/\S*[^\s.,;:!?)\]'"]/g;
const BARE_ADDRESS = /(?:https?:\/\/)?\b[\w-]+(?:\.[\w-]+)*\.(?:io|com|org|dev)\b(?:\/\S*)?/g;
const HASHTAG = /(?<![\w&])#\w*\p{L}[\p{L}\p{N}_]*/gu;
const MARKDOWN = [/\*\*/, /__/, /`/, /\]\(/, /^#{1,6}[ \t]/m];
const PLACEHOLDER = /\bTODO\b|\bTBD\b|\{\{|<[^<>\n]+>/;

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const graphemes = (text) => [...segmenter.segment(text)].length;

// A line break at the end of a file is not part of the post.
const postText = (text) => text.replaceAll('\r\n', '\n').replace(/\n+$/, '');

export function countLinkedIn(text) {
  return postText(text).length;
}

export function countBluesky(text) {
  return graphemes(postText(text));
}

// Mastodon counts every address with the same length.
export function countMastodon(text, linkLength) {
  return graphemes(postText(text).replace(ADDRESS, 'x'.repeat(linkLength)));
}

// The alias keeps the name of the original, so nobody must change an import.
export const aliasCommand = (config) =>
  `npm install ${config.originalPackage}@npm:${config.forkPackage}`;

export const finding = (file, rule, message, value) => ({ file, rule, message, value });

const escape = (text) => text.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');

// A pattern for an address of the config, with or without the slash at its end.
function addressPattern(url, { schemeOptional }) {
  const [scheme, rest] = url.replace(/\/$/, '').split('://');
  const start = schemeOptional ? `(?<![\\w.-])(?:${scheme}://)?` : `${scheme}://`;
  return start + escape(rest);
}

function linkFindings(file, text, { config, network }) {
  const options = { schemeOptional: network === 'bluesky' };
  const links = [
    ['product-link', config.productUrl, 'the fork'],
    ['project-link', config.projectUrl, config.projectName],
  ];
  // Nothing that makes the address longer may follow: no other host and no path.
  const end = '(?!/?[\\w-]|\\.\\w)';
  return links
    .filter(([, url]) => !new RegExp(addressPattern(url, options) + end).test(text))
    .map(([rule, url, name]) => finding(file, rule, `The address of ${name} is missing.`, url));
}

function hashtagFindings(file, text, { config, network }) {
  const used = text.replace(ADDRESS, ' ').match(HASHTAG) ?? [];
  const lower = (tags) => new Set(tags.map((tag) => tag.toLowerCase()));
  const present = lower(used);
  const wanted = lower(config.hashtags);
  const findings = config.hashtags
    .filter((tag) => !present.has(tag.toLowerCase()))
    .map((tag) => finding(file, 'hashtags', `The hashtag ${tag} is missing.`, tag));
  if (network !== 'mastodon') return findings;
  const more = used.filter((tag) => !wanted.has(tag.toLowerCase()));
  return findings.concat(
    more.map((tag) => finding(file, 'hashtags', `Remove the hashtag ${tag}.`, tag)),
  );
}

const MAKING = /\b(?:made|make|created|recorded|produced|generated|built)\b/i;

// The note says that AI helped to make the picture.
function hasAiNote(words) {
  return words
    .split(/(?<=[.!?])\s+|\n+/)
    .some((sentence) =>
      [/\b(?:picture|image)s?\b/i, /\bAI\b/, MAKING].every((word) => word.test(sentence)),
    );
}

function aiNoteFindings(file, words, hasPicture) {
  if (hasAiNote(words) === hasPicture) return [];
  const message = hasPicture
    ? 'Add one sentence which says that AI helped to make the picture.'
    : 'Remove the note about AI and the picture, because there is no picture.';
  return [finding(file, 'ai-note', message)];
}

// The fork has open security issues, so no post makes a promise about security.
const SECURITY = /\b(?:(?:in)?secur(?:e|ely|ity)|(?:un)?safe(?:r|ly)?|exploit\w*|vulnerab(?:le|ility|ilities)|CVE-\d+-\d+)\b/i;

// What each post must say, or must not say, about the fork.
function forkFindings(file, words, { config, network }) {
  const findings = [];
  const check = (isGood, rule, message, value) => {
    if (!isGood) findings.push(finding(file, rule, message, value));
  };
  check(/\bfork\b/i.test(words), 'fork-word', 'Say that this is a fork of exceljs.');
  check(/\balias\b/i.test(words), 'alias', 'Say that the imports can stay with an npm alias.');
  const word = words.match(SECURITY)?.[0];
  check(!word, 'security-word', 'Remove the words about security.', word);
  if (network === 'linkedin') {
    const isClear = /\bnot affiliated\b/i.test(words);
    check(isClear, 'affiliation', 'Say that the fork is not affiliated with the original project.');
    const command = aliasCommand(config);
    check(words.includes(command), 'npm-command', `Add the command: ${command}`, command);
  }
  if (network === 'mastodon') {
    const name = words.match(/@\w[\w./-]*/)?.[0];
    check(!name, 'mention', 'Mastodon can read this as the name of an account.', name);
  }
  return findings;
}

function linkedInWarnings(file, text, { aimMin, aimMax, firstParagraph }) {
  const warnings = [];
  const length = countLinkedIn(text);
  if (length < aimMin || length > aimMax) {
    const message = `Aim for ${aimMin} to ${aimMax} characters.`;
    warnings.push(finding(file, 'length-aim', message, length));
  }
  const first = countLinkedIn(text.split(/\n\s*\n/)[0]);
  if (first > firstParagraph) {
    const message = `LinkedIn hides text. Keep the first paragraph to ${firstParagraph} characters.`;
    warnings.push(finding(file, 'first-paragraph', message, first));
  }
  return warnings;
}

// Gives the problems and the warnings of one post.
export function checkPost(network, content, { config, hasPicture }) {
  const { file, count } = NETWORKS[network];
  const limits = config.posts[network];
  const text = postText(content);
  if (!text.trim()) {
    return { problems: [finding(file, 'empty', 'The post is empty.')], warnings: [] };
  }
  const problems = [];
  // Only the count of Mastodon uses the length of an address.
  const length = count(text, limits.linkLength);
  if (length > limits.max) {
    const message = `The post is too long. The limit is ${limits.max} characters.`;
    problems.push(finding(file, 'length', message, length));
  }
  problems.push(...linkFindings(file, text, { config, network }));
  const words = text.replace(BARE_ADDRESS, ' ').replace(HASHTAG, ' ');
  if (!words.includes(config.projectName)) {
    const message = `The text does not name ${config.projectName}.`;
    problems.push(finding(file, 'project-name', message, config.projectName));
  }
  problems.push(...forkFindings(file, words, { config, network }));
  problems.push(...hashtagFindings(file, text, { config, network }));
  const mark = MARKDOWN.map((pattern) => text.match(pattern)?.[0]).find(Boolean);
  if (mark) {
    const message = 'Remove the Markdown marks. The post is plain text.';
    problems.push(finding(file, 'markdown', message, mark.trim()));
  }
  const placeholder = text.match(PLACEHOLDER)?.[0];
  if (placeholder) {
    problems.push(finding(file, 'placeholder', 'Replace the placeholder text.', placeholder));
  }
  if (network === 'mastodon') problems.push(...aiNoteFindings(file, words, hasPicture));
  return { problems, warnings: network === 'linkedin' ? linkedInWarnings(file, text, limits) : [] };
}

// Gives null for a missing file.
async function readText(folder, file) {
  try {
    return await readFile(join(folder, file), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

const missing = (file) => finding(file, 'missing-file', `The file ${file} is missing.`);

function altTextFindings(content, config) {
  const { max } = config.posts.altText;
  const text = postText(content);
  if (!text.trim()) return [finding(ALT_TEXT, 'empty', 'The alt text is empty.')];
  const problems = [];
  const length = graphemes(text);
  if (length > max) {
    const message = `The alt text is too long for Mastodon. The limit is ${max} characters.`;
    problems.push(finding(ALT_TEXT, 'length', message, length));
  }
  // The picture shows the command, but nobody can copy it from there.
  const command = aliasCommand(config);
  if (!text.includes(command)) {
    problems.push(finding(ALT_TEXT, 'npm-command', `Add the command: ${command}`, command));
  }
  return problems;
}

// Checks the files of a session. There is a picture when there is a picture.json.
export async function checkTexts(folder, { config }) {
  const hasPicture = (await readText(folder, PICTURE)) !== null;
  const problems = [];
  const warnings = [];
  for (const [network, { file }] of Object.entries(NETWORKS)) {
    const content = await readText(folder, file);
    if (content === null) {
      problems.push(missing(file));
      continue;
    }
    const result = checkPost(network, content, { config, hasPicture });
    problems.push(...result.problems);
    warnings.push(...result.warnings);
  }
  if (hasPicture) {
    const altText = await readText(folder, ALT_TEXT);
    if (altText === null) problems.push(missing(ALT_TEXT));
    else problems.push(...altTextFindings(altText, config));
  }
  return { problems, warnings };
}
