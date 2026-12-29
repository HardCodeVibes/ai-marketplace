// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The checks of the posts: length, addresses, name, hashtags and marks.

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The limits of each network are in config.json.
const NETWORKS = {
  linkedin: { file: 'LINKED-IN.md', count: countLinkedIn },
  bluesky: { file: 'BLUE-SKY.md', count: countBluesky },
  mastodon: { file: 'MASTODON.md', count: countMastodon },
};
const ALT_TEXT = 'ALT-TEXT.md';
const FACTS = 'facts.md';
const STORYBOARD = 'storyboard.json';
// Files that only a session with posts has.
const NEWS_FILE = /^(?:LINKED-IN|BLUE-SKY|MASTODON|ALT-TEXT)\.md$|^storyboard\.json$|\.mp4$/;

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
    ['product-link', config.productUrl, 'EmuStation Builder'],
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

// The note says that AI helped to make the video.
function hasAiNote(text) {
  return text
    .replace(ADDRESS, ' ')
    .replace(HASHTAG, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .some((sentence) => [/\bvideos?\b/i, /\bAI\b/, MAKING].every((word) => word.test(sentence)));
}

function aiNoteFindings(file, text, hasVideo) {
  if (hasAiNote(text) === hasVideo) return [];
  const message = hasVideo
    ? 'Add one sentence which says that AI helped to make the video.'
    : 'Remove the note about AI and the video, because there is no video.';
  return [finding(file, 'ai-note', message)];
}

const NO_GAMES = /\bno games\b|\bwithout games\b|\byour own games\b|\bgames are not included\b/i;

function gamesWarnings(file, text) {
  if (NO_GAMES.test(text)) return [];
  return [finding(file, 'no-games', 'Say that no games are included.')];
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
export function checkPost(network, content, { config, hasVideo }) {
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
  if (network === 'mastodon') problems.push(...aiNoteFindings(file, text, hasVideo));
  const warnings = network === 'linkedin' ? linkedInWarnings(file, text, limits) : [];
  // Bluesky often has no room for it.
  if (network !== 'bluesky') warnings.push(...gamesWarnings(file, text));
  return { problems, warnings };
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

function altTextFindings(content, { max }) {
  const text = postText(content);
  if (!text.trim()) return [finding(ALT_TEXT, 'empty', 'The alt text is empty.')];
  const length = graphemes(text);
  if (length <= max) return [];
  const message = `The alt text is too long for Mastodon. The limit is ${max} characters.`;
  return [finding(ALT_TEXT, 'length', message, length)];
}

// A release without news has only facts.md, with the reason.
async function checkNoNews(folder) {
  const facts = await readText(folder, FACTS);
  const problems = [];
  if (facts === null) problems.push(missing(FACTS));
  else if (!facts.trim()) problems.push(finding(FACTS, 'empty', 'facts.md is empty.'));
  const files = (await readdir(folder)).filter((name) => NEWS_FILE.test(name)).sort();
  const message = 'A release without news has no posts and no video.';
  problems.push(...files.map((name) => finding(name, 'not-expected', message)));
  return { problems, warnings: [] };
}

// Checks the files of a session. There is a video when there is a storyboard.
export async function checkTexts(folder, { config, noNews = false }) {
  if (noNews) return checkNoNews(folder);
  const hasVideo = (await readText(folder, STORYBOARD)) !== null;
  const problems = [];
  const warnings = [];
  for (const [network, { file }] of Object.entries(NETWORKS)) {
    const content = await readText(folder, file);
    if (content === null) {
      problems.push(missing(file));
      continue;
    }
    const result = checkPost(network, content, { config, hasVideo });
    problems.push(...result.problems);
    warnings.push(...result.warnings);
  }
  if (hasVideo) {
    const altText = await readText(folder, ALT_TEXT);
    if (altText === null) problems.push(missing(ALT_TEXT));
    else problems.push(...altTextFindings(altText, config.posts.altText));
  }
  return { problems, warnings };
}
