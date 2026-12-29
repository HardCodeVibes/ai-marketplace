#!/usr/bin/env bash
# Copyright 2026 Marcel Joachim Kloubert <marcel@kloubert.dev>
# Licensed under the MIT License. See LICENSE in the project root for details.
# SPDX-License-Identifier: MIT

# Usage: setup.sh <copy of es-builder> <cache folder>
# Installs the programs of the recorder of es-builder, without a recording.
set -euo pipefail

export DEMOS_ROOT=$1 DEMOS_CACHE=$2
# shellcheck source=/dev/null
. "$DEMOS_ROOT/scripts/demos/lib/tools.sh"
tools_install
