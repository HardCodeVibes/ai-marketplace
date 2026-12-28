// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

/**
 * Records scenes with the changed recorder. The skill copies this file into its copy of AI ToolBelt:
 * POSTS_OUT=FOLDER node scripts/demos/run.ts ID...
 */

import * as path from 'node:path';

import { record } from './lib/record.ts';
import type { Scene } from './lib/stage.ts';
import { findTools, type DemoTools } from './lib/tools.ts';

async function main(ids: string[]): Promise<void> {
  if (!process.env['POSTS_OUT']) {
    throw new Error('Set POSTS_OUT to the folder for the recordings.');
  }
  const tools = (await findTools()) as DemoTools;
  for (const id of ids) {
    const file = path.join(process.cwd(), 'scripts', 'demos', 'scenes', `${id}.ts`);
    const { scene } = (await import(file)) as { scene: Scene };
    await record(id, scene, tools);
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    process.stderr.write(`${e.message}\n`);
  }
  process.exitCode = 1;
}
// A scene can leave a small server open.
process.exit();
