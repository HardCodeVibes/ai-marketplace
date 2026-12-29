// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// The state of a release on GitHub. The web UI finds an update only there.

import { shortTag } from './range.mjs';

const TIMEOUT = 10_000;

// A problem here never stops the skill. Marcel then looks at the release himself.
export async function readRelease({ config, tag, fetch = globalThis.fetch }) {
  const unknown = (reason) => ({ state: 'unknown', url: null, reason });
  let response;
  let release;
  try {
    response = await fetch(config.releaseApi + tag, {
      headers: { accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (response.status === 404) return { state: 'no-release', url: null };
    if (!response.ok) return unknown(`GitHub answered with the status ${response.status}.`);
    release = await response.json();
  } catch (error) {
    return unknown(`GitHub gave no usable answer: ${error.message}.`);
  }
  const name = `emustation-rpi4-${shortTag(tag).slice(1)}.esu`;
  const isReady = release.assets?.some((asset) => asset.name === name && asset.state === 'uploaded');
  return { state: isReady ? 'ready' : 'no-file', url: release.html_url };
}
