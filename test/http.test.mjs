// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { createHttp, FlowError } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/http.mjs';

const URL1 = 'https://api.github.com/repos/o/r/issues';

let cacheDir;
beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'http-test-'));
});
afterEach(async () => {
  await rm(cacheDir, { recursive: true, force: true });
});

function reply(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

// Gives the replies in order. The last one repeats.
function fakeFetch(...replies) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, headers: new Headers(init.headers) });
    return replies[Math.min(calls.length, replies.length) - 1].clone();
  };
  return { fetch, calls };
}

function failsWith(code) {
  return (error) => error instanceof FlowError && error.code === code;
}

test('sends only GET without an Authorization header', async () => {
  const { fetch, calls } = fakeFetch(
    reply([1], { headers: { link: `<${URL1}?page=2>; rel="next"` } }),
    reply([2]),
  );
  const http = createHttp({ fetch, cacheDir });

  await http.getAllPages(URL1);
  await http.getJson(`${URL1}/1`, { fresh: true });

  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.method, 'GET');
    assert.equal(call.headers.has('authorization'), false);
    assert.equal(call.headers.has('cookie'), false);
  }
});

test('uses the cache for 60 seconds, and fresh skips it', async () => {
  const { fetch, calls } = fakeFetch(reply({ n: 1 }), reply({ n: 2 }), reply({ n: 3 }));
  let time = 1_000_000;
  const http = createHttp({ fetch, cacheDir, now: () => time });

  assert.deepEqual(await http.getJson(URL1), { n: 1 });
  time += 59_999;
  assert.deepEqual(await http.getJson(URL1), { n: 1 });
  assert.equal(calls.length, 1);

  assert.deepEqual(await http.getJson(URL1, { fresh: true }), { n: 2 });
  assert.deepEqual(await http.getJson(URL1), { n: 2 });

  time += 60_000;
  assert.deepEqual(await http.getJson(URL1), { n: 3 });
  assert.equal(calls.length, 3);
});

test('keeps the cache for the next run of the script', async () => {
  const { fetch, calls } = fakeFetch(reply({ n: 1 }));

  await createHttp({ fetch, cacheDir }).getJson(URL1);
  await createHttp({ fetch, cacheDir }).getJson(URL1);

  assert.equal(calls.length, 1);
});

test('getAllPages reads all pages', async () => {
  const { fetch, calls } = fakeFetch(
    reply([1, 2], {
      headers: { link: `<${URL1}?page=2>; rel="next", <${URL1}?page=2>; rel="last"` },
    }),
    reply([3], { headers: { link: `<${URL1}?page=1>; rel="prev"` } }),
  );
  const http = createHttp({ fetch, cacheDir });

  assert.deepEqual(await http.getAllPages(URL1), [1, 2, 3]);
  assert.equal(calls[1].url, `${URL1}?page=2`);
  // The cache keeps the link to the next page.
  assert.deepEqual(await http.getAllPages(URL1), [1, 2, 3]);
  assert.equal(calls.length, 2);
});

test('an allowed 404 gives null, another 404 is an error', async () => {
  const { fetch } = fakeFetch(reply({ message: 'Not Found' }, { status: 404 }));
  const http = createHttp({ fetch, cacheDir });

  assert.equal(await http.getJson(URL1, { allow404: true }), null);
  assert.equal(await http.getAllPages(URL1, { allow404: true }), null);
  await assert.rejects(http.getJson(URL1), failsWith('http'));
});

test('rate limit', async () => {
  const limited = reply(
    {},
    { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798327509' } },
  );
  const tooMany = reply({}, { status: 429, headers: { 'x-ratelimit-reset': '1798327509' } });

  for (const answer of [limited, tooMany]) {
    const http = createHttp({ fetch: fakeFetch(answer).fetch, cacheDir });
    await assert.rejects(http.getJson(URL1), (error) => {
      assert.equal(error.code, 'rate-limit');
      assert.equal(error.details.resetAt, '2026-12-26T23:25:09.000Z');
      assert.match(error.message, /2026-12-26T23:25:09\.000Z/);
      return true;
    });
  }
});

test('rate limit with only retry-after', async () => {
  const { fetch } = fakeFetch(reply({}, { status: 403, headers: { 'retry-after': '60' } }));
  const http = createHttp({ fetch, cacheDir, now: () => Date.parse('2026-12-26T23:00:00Z') });

  await assert.rejects(http.getJson(URL1), (error) => {
    assert.equal(error.code, 'rate-limit');
    assert.equal(error.details.resetAt, '2026-12-26T23:01:00.000Z');
    return true;
  });
});

test('rate limit in the middle of the pages gives no partial list', async () => {
  const { fetch } = fakeFetch(
    reply([1], { headers: { link: `<${URL1}?page=2>; rel="next"` } }),
    reply({}, { status: 429 }),
  );
  const http = createHttp({ fetch, cacheDir });

  await assert.rejects(http.getAllPages(URL1), failsWith('rate-limit'));
});

test('other errors', async () => {
  for (const status of [500, 403]) {
    const http = createHttp({ fetch: fakeFetch(reply({}, { status })).fetch, cacheDir });
    await assert.rejects(http.getJson(URL1), failsWith('http'));
  }

  const offline = createHttp({
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
    cacheDir,
  });
  await assert.rejects(offline.getJson(URL1), failsWith('network'));

  const broken = createHttp({ fetch: async () => new Response('<html>'), cacheDir });
  await assert.rejects(broken.getJson(URL1), failsWith('http'));
});
