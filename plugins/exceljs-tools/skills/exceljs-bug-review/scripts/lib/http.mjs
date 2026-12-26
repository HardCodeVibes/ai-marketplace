// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Anonymous GET requests only. There is no way to send a token.

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const TIMEOUT_MS = 30_000;

export class FlowError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'FlowError';
    this.code = code;
    if (details) this.details = details;
  }
}

export function createHttp({
  fetch = globalThis.fetch,
  cacheDir,
  now = Date.now,
  ttlMs = 60_000,
} = {}) {
  const cacheFile = (url) => join(cacheDir, `${createHash('sha256').update(url).digest('hex')}.json`);

  async function readCache(url) {
    try {
      const entry = JSON.parse(await readFile(cacheFile(url), 'utf8'));
      const age = now() - entry.time;
      return age >= 0 && age < ttlMs ? entry : null;
    } catch {
      return null;
    }
  }

  // The cache only saves requests. A failure here must not stop the flow.
  async function writeCache(url, entry) {
    try {
      await mkdir(cacheDir, { recursive: true });
      const temp = `${cacheFile(url)}.${process.pid}`;
      await writeFile(temp, JSON.stringify(entry));
      await rename(temp, cacheFile(url));
    } catch {
      // Go on without a cache.
    }
  }

  function resetTime(headers) {
    const retryAfter = Number(headers.get('retry-after') ?? NaN);
    const reset = Number(headers.get('x-ratelimit-reset') ?? NaN);
    if (Number.isFinite(retryAfter)) return new Date(now() + retryAfter * 1000).toISOString();
    if (Number.isFinite(reset)) return new Date(reset * 1000).toISOString();
    return null;
  }

  async function request(url) {
    let response;
    let text;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch (error) {
      throw new FlowError('network', `Cannot reach ${url}. Check the network and try again.`, {
        url,
        reason: error.message,
      });
    }

    const { status, headers } = response;
    const limited =
      status === 429 ||
      (status === 403 &&
        (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')));
    if (limited) {
      const resetAt = resetTime(headers);
      const end = resetAt ? `The limit ends at ${resetAt}.` : 'Try again later.';
      throw new FlowError('rate-limit', `The request limit is reached. ${end}`, { url, resetAt });
    }
    if (status === 404) return { status };

    const failed = new FlowError('http', `The request to ${url} failed with status ${status}.`, {
      url,
      status,
    });
    if (!response.ok) throw failed;
    const next = /<([^>]*)>\s*;\s*rel="next"/.exec(headers.get('link') ?? '')?.[1] ?? null;
    try {
      return { status, next, data: JSON.parse(text) };
    } catch {
      throw failed;
    }
  }

  async function get(url, { fresh = false, allow404 = false } = {}) {
    let entry = fresh ? null : await readCache(url);
    if (!entry) {
      entry = { time: now(), ...(await request(url)) };
      await writeCache(url, entry);
    }
    if (entry.status !== 404) return entry;
    if (allow404) return null;
    throw new FlowError('http', `Nothing found at ${url} (status 404).`, { url, status: 404 });
  }

  return {
    async getJson(url, options) {
      const entry = await get(url, options);
      return entry && entry.data;
    },

    async getAllPages(url, options) {
      const items = [];
      for (let page = url; page; ) {
        const entry = await get(page, options);
        if (!entry) return null;
        items.push(...entry.data);
        page = entry.next;
      }
      return items;
    },
  };
}
