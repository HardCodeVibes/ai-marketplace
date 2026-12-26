// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Finds the current step of the flow. The state comes from GitHub, npm and git.
// The checks go from the first step to the last. A check reads only what its step needs.

import { FlowError } from './http.mjs';
import { readForkIssues, readOriginalIssue, repoApi } from './upstream.mjs';

const BRANCH_REF = 'refs/heads/';

// Who acts first in the step.
const WHO = {
  'need-issue': 'agent',
  done: 'agent',
  'need-branch': 'marcel',
  'need-push': 'agent',
  'need-pr': 'marcel',
  'pr-closed': 'marcel',
  'wrong-base': 'marcel',
  'pr-tests-running': 'agent',
  'pr-tests-failed': 'agent',
  'need-merge': 'marcel',
  'main-tests-running': 'agent',
  'main-tests-failed': 'agent',
  'need-tag': 'marcel',
  'release-running': 'agent',
  'release-failed': 'agent',
  'need-npm-approval': 'marcel',
  'need-release-publish': 'marcel',
  'need-final-comment': 'marcel',
};

const sameText = (a, b) => a.toLowerCase() === b.toLowerCase();
const byNumber = (a, b) => a.number - b.number;

export function nextVersion(versions) {
  const stable = versions
    .map((version) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version))
    .filter(Boolean)
    .map((match) => match.slice(1).map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  if (stable.length === 0) throw new FlowError('no-version', 'There is no stable version.');
  const [major, minor, patch] = stable.at(-1);
  return `${major}.${minor}.${patch + 1}`;
}

// Anybody can write the marker into an issue. Only an issue of the assignee counts.
function findForkIssue(issues, number, config, notes) {
  const marker = new RegExp(`<!--\\s*upstream-issue:\\s*${number}\\s*-->`);
  const isOwn = ({ user }) => sameText(user?.login ?? '', config.assignee);
  const marked = issues
    .filter((issue) => !issue.pull_request && marker.test(issue.body ?? ''))
    .sort(byNumber);
  for (const issue of marked.filter((issue) => !isOwn(issue))) {
    notes.push(
      `This issue has the marker, but ${config.assignee} did not open it. It is ignored: ${issue.html_url}`,
    );
  }
  const found = marked.filter(isOwn);
  const open = found.filter(({ state }) => state === 'open');
  if (open.length > 1) {
    const list = open.map((issue) => `#${issue.number}`).join(', ');
    notes.push(
      `More than one open issue has the marker: ${list}. This check uses #${open[0].number}.`,
    );
  }
  return open[0] ?? found.at(-1);
}

function issueNotes(issue, config) {
  const notes = [];
  if (!issue.labels.some(({ name }) => sameText(name, config.label))) {
    notes.push(`The issue has no label "${config.label}".`);
  }
  if (!issue.assignees.some(({ login }) => sameText(login, config.assignee))) {
    notes.push(`The issue is not assigned to ${config.assignee}.`);
  }
  if (issue.type?.name !== 'Bug') notes.push('The type of the issue is not "Bug".');
  return notes;
}

// The line with the mentions of the authors, if the issue starts with it.
function authorsLine(body) {
  const line = body.split(/\r?\n/, 1)[0].trim();
  return line.startsWith('@') ? line : '';
}

// A pull request that is closed without a merge counts only if there is no other one.
function findPull(pulls, prefix, fork) {
  const found = pulls
    .filter(({ head }) => sameText(head.repo?.full_name ?? '', fork) && head.ref.startsWith(prefix))
    .sort(byNumber);
  return found.findLast((pull) => pull.state === 'open' || pull.merged_at) ?? found.at(-1);
}

function newestRun(runs, workflow, branch) {
  return runs
    .filter(({ name, head_branch }) => name === workflow && (!branch || head_branch === branch))
    .reduce((newest, run) => (newest && newest.id > run.id ? newest : run), undefined);
}

// No run yet counts as running. Every end without success counts as failed.
function runState(run, notes) {
  if (run?.status !== 'completed') return 'running';
  if (run.conclusion === 'success') return 'green';
  notes.push(`The run of "${run.name}" ended with "${run.conclusion}": ${run.html_url}`);
  return 'failed';
}

export async function readStatus({ http, git, config, number, fresh = false }) {
  const api = repoApi(config.fork);
  const notes = [];
  // versionTaken: the tag of the version exists on another commit than the merge commit.
  const known = { versionTaken: false };
  const result = (step) => ({ step, who: WHO[step], ...known, notes });
  const readRuns = async (sha) =>
    (await http.getJson(`${api}/actions/runs?head_sha=${sha}&per_page=100`, { fresh }))
      .workflow_runs;

  // Only the first steps need the original issue. GitHub allows only a few requests per hour.
  const readOriginal = () => readOriginalIssue({ http, config, number, fresh });
  const forkIssues = await readForkIssues({ http, config, fresh });
  const issue = findForkIssue(forkIssues, number, config, notes);
  if (!issue) {
    // The number can belong to a pull request. Then this read is an error.
    await readOriginal();
    return result('need-issue');
  }
  known.issue = {
    number: issue.number,
    url: issue.html_url,
    title: issue.title,
    authorsLine: authorsLine(issue.body),
  };
  notes.push(...issueNotes(issue, config));
  if (issue.state === 'closed') return result('done');

  const prefix = `fix/${issue.number}-`;
  const pulls = await http.getAllPages(`${api}/pulls?state=all&per_page=100`, { fresh });
  const pull = findPull(pulls, prefix, config.fork);
  if (!pull) {
    const [local, refs] = await Promise.all([git.localBranches(), git.remoteRefs(config.fork)]);
    const onGitHub = [...refs.keys()].find((ref) => ref.startsWith(BRANCH_REF + prefix));
    const branch = onGitHub?.slice(BRANCH_REF.length) ?? local.find((b) => b.startsWith(prefix));
    if (!branch) {
      const { title } = await readOriginal();
      if (issue.title.trim() !== title.trim()) {
        notes.push(`The title of the issue differs from the original: "${title}"`);
      }
      return result('need-branch');
    }
    known.branch = branch;
    return result(onGitHub ? 'need-pr' : 'need-push');
  }

  // The branch itself can be deleted after the merge.
  known.branch = pull.head.ref;
  known.pr = {
    number: pull.number,
    url: pull.html_url,
    title: pull.title,
    headSha: pull.head.sha,
    mergeSha: pull.merged_at ? pull.merge_commit_sha : null,
  };
  const { headSha, mergeSha } = known.pr;
  if (pull.state === 'closed' && !mergeSha) return result('pr-closed');
  if (pull.base.ref !== config.branch) return result('wrong-base');

  const runs = await readRuns(mergeSha ?? headSha);
  const tests = runState(newestRun(runs, config.testWorkflow), notes);
  if (tests !== 'green') return result(`${mergeSha ? 'main' : 'pr'}-tests-${tests}`);
  if (!mergeSha) return result('need-merge');

  const packageUrl = `https://raw.githubusercontent.com/${config.fork}/${mergeSha}/package.json`;
  const { version } = await http.getJson(packageUrl, { fresh });
  // The value goes into a tag name and into commands. It is not printed.
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new FlowError('bad-version', `The version in ${packageUrl} is not in the form X.Y.Z.`);
  }
  known.version = version;
  const tag = `v${version}`;
  const tagSha = (await git.remoteRefs(config.fork)).get(`refs/tags/${tag}`);
  if (tagSha !== mergeSha) {
    if (tagSha) {
      known.versionTaken = true;
      notes.push(`Version ${version} is already used. Raise the version first.`);
    }
    return result('need-tag');
  }

  // The tag is on the merge commit, so its run is in the same list.
  const release = runState(newestRun(runs, config.releaseWorkflow, tag), notes);
  if (release !== 'green') return result(`release-${release}`);

  const npmUrl = `https://registry.npmjs.org/${config.npmPackage.replace('/', '%2f')}`;
  const npm = await http.getJson(npmUrl, { fresh, allow404: true });
  if (!Object.hasOwn(npm?.versions ?? {}, version)) return result('need-npm-approval');

  // Anonymous users get a 404 for a draft.
  const published = await http.getJson(`${api}/releases/tags/${encodeURIComponent(tag)}`, {
    fresh,
    allow404: true,
  });
  if (!published || published.draft) return result('need-release-publish');
  return result('need-final-comment');
}
