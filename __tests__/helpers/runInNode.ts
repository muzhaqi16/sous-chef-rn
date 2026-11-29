import { spawnSync } from 'node:child_process';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');

/** Writes the result to fd 3, a pipe no library prints to. */
const PRELUDE =
  "const report = value => require('node:fs').writeSync(3, JSON.stringify(value));\n";

/**
 * Runs `script` in a plain Node process at the repo root and returns the value
 * it passes to `report`. For what Jest cannot load: the composed ESLint config
 * pulls in ESM-only graphql-eslint dependencies. The result skips stdout,
 * where `@graphql-tools/load` prints a timing line per document under `DEBUG`.
 */
export function runInNode<T>(script: string): T {
  const run = spawnSync('node', ['-e', PRELUDE + script], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe', 'pipe'],
    maxBuffer: Infinity,
  });
  const reported = run.output[3];
  if (run.error || run.status !== 0 || !reported) {
    throw new Error(
      `The script reported nothing (status ${String(run.status)}): ${
        run.error?.message ?? run.stderr.slice(-2000)
      }`,
    );
  }
  return JSON.parse(reported) as T;
}
