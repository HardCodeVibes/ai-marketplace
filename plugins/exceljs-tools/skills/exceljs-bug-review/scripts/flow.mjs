// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The command line of the skill. It prints one JSON object for each command.
// It only reads from GitHub, npm and git. It writes files below config.workDir.

import { realpathSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { branchCommands, branchName, commitCommands, tagCommands } from './lib/commands.mjs';
import { createHttp, FlowError } from './lib/http.mjs';
import { createGit, findCredentials, run as runProgram } from './lib/local.mjs';
import { nextVersion, readStatus } from './lib/status.mjs';
import { checkText, issueLink, mentions, prLink, renderComment, renderIssue } from './lib/texts.mjs';
import { parseIssueArg, readOriginalIssue, readUpstream, repoApi } from './lib/upstream.mjs';

const RUN_HERE = 'Run this in your exceljs folder, outside of the container.';
// The steps in which a commit or a new pull request makes sense.
const PR_STEPS = ['need-push', 'need-pr'];
const COMMIT_STEPS = [...PR_STEPS, 'pr-tests-running', 'pr-tests-failed', 'need-merge'];

const usageError = (message) => new FlowError('usage', message);
const readSkillFile = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

// Only the path and the error code go into the message, never a content.
async function readInput(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    throw new FlowError('file', `Cannot read ${path} (${error.code}).`, { path });
  }
}

async function readText(path) {
  const text = (await readInput(path)).trim();
  if (!text) throw new FlowError('bad-text', `The file ${path} is empty.`, { path });
  return text;
}

const workFile = ({ config, number }, name) => join(config.workDir, String(number), name);

async function writeWorkFile(context, name, content) {
  const path = workFile(context, name);
  try {
    await mkdir(join(context.config.workDir, String(context.number)), { recursive: true });
    await writeFile(path, `${content}\n`);
  } catch (error) {
    throw new FlowError('file', `Cannot write ${path} (${error.code}).`, { path });
  }
  return path;
}

async function removeWorkFile(context, name) {
  const path = workFile(context, name);
  try {
    await rm(path, { force: true });
  } catch (error) {
    throw new FlowError('file', `Cannot delete ${path} (${error.code}).`, { path });
  }
}

const readState = async (context) =>
  JSON.parse(await readFile(workFile(context, 'state.json'), 'utf8'));

const writeNextStep = (context, title, ...parts) =>
  writeWorkFile(context, 'next-step.md', [`# ${title}`, ...parts].join('\n\n'));

// The fence is longer than each run of backticks in the text.
function codeBlock(text, language) {
  const runs = text.match(/`+/g) ?? [];
  const fence = '`'.repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
  return `${fence}${language}\n${text}\n${fence}`;
}

// A bracket in the URL would end the Markdown link.
const markdownLink = (label, url) =>
  `[${label}](${url.replaceAll('(', '%28').replaceAll(')', '%29')})`;

const tooLong = (path) =>
  'The text is too long for the link. Copy all text from this file into the description: ' +
  `\`${path}\``;

function assertGoodText(text, context, allowedMentions) {
  const { errors, warnings } = checkText(text, { allowedMentions, config: context.config });
  if (errors.length > 0) {
    throw new FlowError('bad-text', 'The text is not safe to submit. Change it.', { errors });
  }
  return warnings;
}

// Marcel acts on the answer, so most callers want a fresh read.
const statusOf = ({ http, git, config, number }, fresh = true) =>
  readStatus({ http, git, config, number, fresh });

function wrongStep(status, needed) {
  return new FlowError(
    'wrong-step',
    `This command needs ${needed}. The current step is "${status.step}".`,
    { step: status.step, notes: status.notes },
  );
}

// The branch of the fix, if the current step is one of the given steps.
async function branchFor(context, steps) {
  const status = await statusOf(context);
  if (!steps.includes(status.step)) throw wrongStep(status, `one of the steps ${steps.join(', ')}`);
  return status.branch;
}

// The version comes from the tags of the fork and from npm.
async function readNextVersion({ http, git, config }) {
  const npmUrl = `https://registry.npmjs.org/${config.npmPackage.replace('/', '%2f')}`;
  const [refs, npm] = await Promise.all([
    git.remoteRefs(config.fork),
    http.getJson(npmUrl, { fresh: true, allow404: true }),
  ]);
  const tags = [...refs.keys()]
    .filter((ref) => ref.startsWith('refs/tags/'))
    .map((ref) => ref.slice('refs/tags/'.length));
  return nextVersion([...tags, ...Object.keys(npm?.versions ?? {})]);
}

// What git knows about the repository folder and about the fork.
async function repoState({ git, config }, blockers) {
  const [branch, changedFiles, local, refs] = await Promise.all([
    git.currentBranch(),
    git.changedFiles(),
    git.localHead(config.branch),
    // With a credential on this computer, nothing goes to GitHub.
    blockers.length > 0 ? null : git.remoteRefs(config.fork),
  ]);
  const remote = refs?.get(`refs/heads/${config.branch}`) ?? null;
  const current = refs ? local !== null && local === remote : null;
  return { branch, changedFiles, hcvMain: { local, remote, current } };
}

// A git problem must not hide the blockers and warnings.
async function check(context) {
  const { blockers, warnings } = await context.credentials();
  try {
    return { blockers, warnings, ...(await repoState(context, blockers)) };
  } catch (error) {
    const { code, message } = failure(error).output;
    return { ok: false, blockers, warnings, error: { code, message } };
  }
}

const upstream = ({ http, config, number, pulls }) =>
  readUpstream({ http, config, number, pr: pulls });

const status = (context) => statusOf(context, context.values.fresh === true);

const version = async (context) => ({ version: await readNextVersion(context) });

// The text and the title that the last call showed. Empty if there are none on this computer.
async function shownIssue(context) {
  try {
    const { title } = await readState(context);
    return { title, text: await readFile(workFile(context, 'issue.md'), 'utf8') };
  } catch {
    return {};
  }
}

// Without --approved, it gives only the text. So no link exists before Marcel says yes.
async function createIssueLink(context) {
  const { http, config, number, pulls, values } = context;
  // An old link belongs to an old text. Remove it before anything can fail.
  await removeWorkFile(context, 'next-step.md');
  const assessment = await readText(values.assessment);
  // Before any write: a second issue would be wrong, and the saved files belong to the first one.
  const { issue } = await statusOf(context);
  if (issue) {
    const message = `The issue exists in the fork: ${issue.url}`;
    throw new FlowError('issue-exists', message, { url: issue.url });
  }
  const original = await readOriginalIssue({ http, config, number });
  const prs = await Promise.all(
    pulls.map((pull) => http.getJson(`${repoApi(config.upstream)}/pulls/${pull}`)),
  );
  const authors = mentions([original.user, ...prs.map((pr) => pr.user)]);
  const newVersion = await readNextVersion(context);
  const body = renderIssue({
    template: await readSkillFile('templates/issue.md'),
    authors,
    agent: values.agent,
    hasPullRequest: prs.length > 0,
    assessment,
    nextVersion: newVersion,
    number,
  });
  const warnings = assertGoodText(body, context, authors);
  const { title } = original;

  if (!values.approved) {
    const issueFile = await writeWorkFile(context, 'issue.md', body);
    await writeWorkFile(context, 'state.json', JSON.stringify({ authors, title }, null, 2));
    return { approved: false, title, text: body, nextVersion: newVersion, warnings, issueFile };
  }

  const shown = await shownIssue(context);
  if (shown.title !== title || shown.text !== `${body}\n`) {
    throw new FlowError(
      'not-approved',
      'This is not the text of the last call. Run issue-link without --approved, show the new ' +
        'title and text, and ask again.',
    );
  }
  const issueFile = workFile(context, 'issue.md');
  const link = issueLink({ config, title, body });
  const nextStep = await writeNextStep(
    context,
    'Create the issue',
    markdownLink('Open the new issue', link.url),
    ...(link.bodyIncluded ? [] : [tooLong(issueFile)]),
    "In the form, set the type to 'Bug' before you submit.",
  );
  return { approved: true, ...link, nextVersion: newVersion, warnings, issueFile, nextStep };
}

async function createBranchCommands(context) {
  const { git, config } = context;
  // A second branch for the same issue would be wrong, for example after the merge.
  const current = await statusOf(context);
  if (current.step !== 'need-branch') throw wrongStep(current, 'the step "need-branch"');
  const branch = branchName(current.issue.number, current.issue.title);
  const commands = branchCommands({ config, remotes: await git.remotes(), branch });
  const nextStep = await writeNextStep(
    context,
    'Create the branch',
    RUN_HERE,
    codeBlock(commands, 'sh'),
  );
  return { branch, commands, notes: current.notes, nextStep };
}

// Reads and checks the pull request text. It writes nothing, so a bad text leaves no file.
async function readPrText(context) {
  const { title } = context.values;
  const body = await readText(context.values.body);
  const warnings = assertGoodText(`${title}\n\n${body}`, context);
  return { title, body, warnings };
}

async function writePr(context, branch, { title, body }) {
  const link = prLink({ config: context.config, branch, title, body });
  const prFile = await writeWorkFile(context, 'pr.md', body);
  return { ...link, prFile };
}

// In a fork, GitHub and git also offer links that lead to the original repository.
const notOtherLinks = ({ upstream }) =>
  'Do not use the link that git prints after the push, and do not use the button ' +
  `"Compare & pull request" on GitHub. Both can open a pull request in the original repository ${upstream}.`;

// The link of a pull request for next-step.md. The warnings come before the link.
const prParts = ({ config }, { url, bodyIncluded, prFile }) => [
  `Use only the link below. ${notOtherLinks(config)}`,
  'Before you submit, check the top of the page: the base repository must be ' +
    `${config.fork}, and the base branch must be ${config.branch}.`,
  markdownLink('Open the new pull request', url),
  ...(bodyIncluded ? [] : [tooLong(prFile)]),
];

async function createCommitCommands(context) {
  const { git, config, values, files } = context;
  const message = await readText(values.message);
  const messageWarnings = assertGoodText(message, context);
  // With --title and --body, Marcel does not have to come back for the link.
  const text = values.title === undefined ? null : await readPrText(context);
  const branch = await branchFor(context, text ? PR_STEPS : COMMIT_STEPS);
  const [remotes, changedFiles] = await Promise.all([git.remotes(), git.changedFiles()]);
  const result = commitCommands({ config, remotes, branch, message, files, changedFiles });
  const { commands, notIncluded } = result;
  const pr = text && (await writePr(context, branch, text));

  const run = [pr ? `1. ${RUN_HERE}` : RUN_HERE, codeBlock(commands, 'sh')];
  if (notIncluded.length > 0) {
    run.push('These changed files are not in the commit:', codeBlock(notIncluded.join('\n'), ''));
  }
  const nextStep = await writeNextStep(
    context,
    'Commit and push',
    ...run,
    ...(pr
      ? ['2. Open this link, check the text and submit.', ...prParts(context, pr)]
      : [notOtherLinks(config)]),
  );
  const warnings = [...new Set([...messageWarnings, ...(text?.warnings ?? [])])];
  return { branch, commands, notIncluded, ...pr, warnings, nextStep };
}

async function createPrLink(context) {
  const text = await readPrText(context);
  const branch = await branchFor(context, PR_STEPS);
  const pr = await writePr(context, branch, text);
  const nextStep = await writeNextStep(context, 'Create the pull request', ...prParts(context, pr));
  return { ...pr, branch, warnings: text.warnings, nextStep };
}

async function createTagCommands(context) {
  const { git, config } = context;
  const current = await statusOf(context);
  if (current.step !== 'need-tag') throw wrongStep(current, 'the step "need-tag"');
  if (current.versionTaken) {
    throw new FlowError(
      'version-taken',
      `Version ${current.version} is already used. Raise the version first.`,
      { version: current.version },
    );
  }
  const commands = tagCommands({
    config,
    remotes: await git.remotes(),
    version: current.version,
    sha: current.pr.mergeSha,
  });
  const nextStep = await writeNextStep(
    context,
    `Tag version ${current.version}`,
    RUN_HERE,
    codeBlock(commands, 'sh'),
  );
  return { version: current.version, commands, nextStep };
}

// null if issue-link did not write the file on this computer.
async function savedAuthors(context) {
  try {
    const { authors } = await readState(context);
    return typeof authors === 'string' ? authors : null;
  } catch {
    return null;
  }
}

async function createComment(context) {
  const current = await statusOf(context);
  if (current.step !== 'need-final-comment') {
    throw wrongStep(current, 'the step "need-final-comment"');
  }
  const comment = renderComment({
    template: await readSkillFile('templates/final-comment.md'),
    authors: (await savedAuthors(context)) ?? current.issue.authorsLine,
    forkPr: current.pr.number,
    version: current.version,
  });
  const commentFile = await writeWorkFile(context, 'comment.md', comment);
  const nextStep = await writeNextStep(
    context,
    'Close the issue',
    markdownLink('Open the issue', current.issue.url),
    codeBlock(comment, 'markdown'),
    'Paste the text and click "Close with comment".',
  );
  return { url: current.issue.url, comment, commentFile, nextStep };
}

const text = { type: 'string' };
const list = { type: 'string', multiple: true };

// required names the options that must have a value. together names options that need each other.
const COMMANDS = {
  check: { run: check, noNumber: true },
  upstream: { run: upstream, options: { pr: list } },
  status: { run: status, options: { fresh: { type: 'boolean' } } },
  'next-version': { run: version, noNumber: true },
  'issue-link': {
    run: createIssueLink,
    options: { assessment: text, agent: text, pr: list, approved: { type: 'boolean' } },
    required: ['assessment', 'agent'],
  },
  'branch-commands': { run: createBranchCommands },
  'commit-commands': {
    run: createCommitCommands,
    options: { message: text, file: list, title: text, body: text },
    required: ['message', 'file'],
    together: ['title', 'body'],
  },
  'pr-link': {
    run: createPrLink,
    options: { title: text, body: text },
    required: ['title', 'body'],
  },
  'tag-commands': { run: createTagCommands },
  comment: { run: createComment },
};

function parsePull(value, config) {
  const prefix = `https://github.com/${config.upstream}/pull/`.toLowerCase();
  const short = value.toLowerCase().startsWith(prefix) ? value.slice(prefix.length) : value;
  const number = /^#?([1-9]\d*)\/?$/.exec(short)?.[1];
  if (!number) throw usageError(`"${value}" is not a pull request of ${config.upstream}.`);
  return Number(number);
}

function parseCommand(argv, config) {
  const [name, ...rest] = argv;
  if (!Object.hasOwn(COMMANDS, name ?? '')) {
    throw usageError(`Use one of these commands: ${Object.keys(COMMANDS).join(', ')}.`);
  }
  const command = COMMANDS[name];

  let parsed;
  try {
    parsed = parseArgs({ args: rest, options: command.options ?? {}, allowPositionals: true });
  } catch (error) {
    // The message is about the arguments only.
    throw usageError(error.message);
  }
  const { values, positionals } = parsed;
  const missing = (command.required ?? []).filter((option) => !values[option]);
  if (missing.length > 0) {
    throw usageError(`"${name}" needs --${missing.join(' and --')}.`);
  }

  const together = command.together ?? [];
  if (together.some((option) => values[option] !== undefined) && !together.every((o) => values[o])) {
    throw usageError(`"${name}" needs --${together.join(' and --')} together.`);
  }

  const [issue, ...more] = positionals;
  // "--file a b" is the same as "--file a --file b".
  const files = values.file ? [...values.file, ...more] : [];
  const count = command.noNumber ? 0 : 1;
  if (positionals.length < count || (!values.file && positionals.length > count)) {
    const wanted = count ? 'one issue number' : 'no issue number';
    throw usageError(`"${name}" needs ${wanted}.`);
  }
  return {
    command,
    values,
    files,
    number: command.noNumber ? undefined : parseIssueArg(issue, config),
    pulls: (values.pr ?? []).map((value) => parsePull(value, config)),
  };
}

async function execute(argv, deps) {
  const {
    env = process.env,
    homeDir = homedir(),
    run = runProgram,
    fetch = globalThis.fetch,
  } = deps;
  const config = deps.config ?? JSON.parse(await readSkillFile('config.json'));
  const { command, ...args } = parseCommand(argv, config);

  const cacheHome = env.XDG_CACHE_HOME || join(homeDir, '.cache');
  const context = {
    ...args,
    config,
    http: createHttp({ fetch, cacheDir: join(cacheHome, 'exceljs-bug-review', 'http') }),
    git: createGit({ run, repoDir: config.repoDir }),
    credentials: () => findCredentials({ env, homeDir, run, repoDir: config.repoDir }),
  };
  if (command.run !== check) {
    const { blockers } = await context.credentials();
    if (blockers.length > 0) {
      throw new FlowError('credentials', 'There are credentials on this computer. Stop here.', {
        blockers,
      });
    }
  }
  return command.run(context);
}

function failure(error) {
  if (error instanceof FlowError) {
    const { code, message, details = {} } = error;
    const exitCode = code === 'usage' || code === 'bad-argument' ? 2 : 1;
    return { exitCode, output: { ok: false, code, message, details } };
  }
  // The message of an unknown error can contain a file content or a value of the environment.
  const kind = [error?.name, error?.code].filter(Boolean).join(' ');
  const message = `An unexpected error stopped the command (${kind}).`;
  return { exitCode: 1, output: { ok: false, code: 'internal', message, details: {} } };
}

// Gives the exit code: 0 for success, 1 for an error, 2 for wrong arguments.
export async function main(argv, deps = {}) {
  const write = deps.write ?? ((chunk) => process.stdout.write(chunk));
  let exitCode = 0;
  let output;
  try {
    output = { ok: true, ...(await execute(argv, deps)) };
    // check reports a git problem together with its findings.
    if (!output.ok) exitCode = 1;
  } catch (error) {
    ({ exitCode, output } = failure(error));
  }
  write(`${JSON.stringify(output, null, 2)}\n`);
  return exitCode;
}

// The skill folder can be a symbolic link, so compare the real paths.
function isStartedDirectly() {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isStartedDirectly()) process.exitCode = await main(process.argv.slice(2));
