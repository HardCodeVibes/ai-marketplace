// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// A fake of the public APIs for the tests. It never uses the network.

import { readFileSync } from 'node:fs';
import { createHttp } from '../plugins/exceljs-tools/skills/exceljs-bug-review/scripts/lib/http.mjs';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

export const config = readJson('../plugins/exceljs-tools/skills/exceljs-bug-review/config.json');

// A new copy for each call, so a test can change it.
export const fixture = (name) => readJson(`./fixtures/${name}.json`);

export const UPSTREAM_API = 'https://api.github.com/repos/exceljs/exceljs';
export const FORK_API = 'https://api.github.com/repos/HardCodeVibes/exceljs';

// routes has the answer for each URL. A Response is used as it is, null is a 404.
// Any other URL is an error: the code reads something that the test does not expect.
export function fakeApi(routes) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    if (!Object.hasOwn(routes, url)) throw new Error(`Unexpected request: ${url}`);
    const answer = routes[url];
    if (answer instanceof Response) return answer.clone();
    return new Response(JSON.stringify(answer), { status: answer === null ? 404 : 200 });
  };
  // Without a cache folder, each read is a request.
  return { http: createHttp({ fetch }), calls, fetch };
}

export const failsWith = (code) => (error) => error.name === 'FlowError' && error.code === code;
