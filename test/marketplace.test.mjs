// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { describe, test } from 'node:test';

const root = new URL('../', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(text(path));

const CLAUDE = '.claude-plugin/marketplace.json';
const CODEX = '.agents/plugins/marketplace.json';
const MANIFESTS = [
  'plugins/exceljs-tools/.claude-plugin/plugin.json',
  'plugins/exceljs-tools/plugin.json',
];
const PATHS = { [CLAUDE]: 'plugins/exceljs-tools', [CODEX]: './plugins/exceljs-tools' };

describe('marketplace', () => {
  test('both catalogs have the same name and plugins', () => {
    const [claude, codex] = [json(CLAUDE), json(CODEX)];
    assert.equal(claude.name, 'hardcodevibes');
    assert.equal(codex.name, 'hardcodevibes');
    const names = (catalog) => catalog.plugins.map((plugin) => plugin.name);
    assert.deepEqual(names(claude), ['exceljs-tools']);
    assert.deepEqual(names(codex), names(claude));
  });

  test('each entry loads an existing folder from the repository on GitHub', () => {
    for (const [file, path] of Object.entries(PATHS)) {
      for (const plugin of json(file).plugins) {
        assert.deepEqual(plugin.source, {
          source: 'git-subdir',
          url: 'https://github.com/HardCodeVibes/ai-marketplace.git',
          path,
          ref: 'main',
        });
        assert.ok(statSync(new URL(plugin.source.path, root)).isDirectory());
        assert.equal('version' in plugin, false, file);
      }
    }
  });

  test('Codex entries have a policy and a category', () => {
    for (const plugin of json(CODEX).plugins) {
      assert.deepEqual(plugin.policy, {
        installation: 'AVAILABLE',
        authentication: 'ON_INSTALL',
      });
      assert.equal(plugin.category, 'Productivity');
    }
  });

  test('both manifests have the same name, version, author and license', () => {
    for (const file of MANIFESTS) {
      const manifest = json(file);
      assert.equal(manifest.name, 'exceljs-tools', file);
      assert.equal(manifest.version, '0.1.0', file);
      assert.deepEqual(manifest.author, { name: 'Marcel Joachim Kloubert' }, file);
      assert.equal(manifest.license, 'MIT', file);
    }
    assert.equal(
      json('plugins/exceljs-tools/plugin.json').$schema,
      'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    );
  });

  test('the JSON files have no email address', () => {
    for (const file of [CLAUDE, CODEX, ...MANIFESTS]) {
      assert.doesNotMatch(text(file), /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, file);
    }
  });
});
