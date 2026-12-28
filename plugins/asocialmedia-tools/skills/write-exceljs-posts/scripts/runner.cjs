// Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
// Licensed under the MIT License. See LICENSE in the project root for details.
// SPDX-License-Identifier: MIT

// Starts one demo: node runner.cjs DEMO ERROR_FILE
// An error of the demo goes into the file, so its text does not depend on the stack.

const { writeFileSync } = require('node:fs');

const [, , demo, errorFile] = process.argv;

// A rejected promise without a handler comes here, too.
process.on('uncaughtException', (error) => {
  writeFileSync(errorFile, `${error?.name ?? 'Error'}: ${error?.message ?? error}`);
  process.exit(1);
});

require(demo);
