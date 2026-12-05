#!/usr/bin/env node
// The `romlift` bin (package.json's `bin` is its build, dist/cli/bin.js): shell/launcher.ts checks the Node version
// and runs main.ts in a child Node under the heap cap. A plain `env node` first line starts everywhere, where
// `env -S node --max-old-space-size=…` needs an `env` that splits its argument (BusyBox's does not). Like the
// launcher, this file keeps to syntax an old Node parses, since the refusal must reach it.
import { runLauncher } from '../shell/launcher.ts';

runLauncher(import.meta.url);
