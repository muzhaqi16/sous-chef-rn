/**
 * Probe for the `lint-staged` pin (`docs/development.md` § Pinned
 * dependencies): a commit carries only what was staged, even when a tracked
 * file changes while the tasks run, as another session's edit does in this
 * shared checkout. From 17.6, a commit naming no path stages every tracked
 * file that changed during the run; a private-index commit names none.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const LINT_STAGED = require.resolve('lint-staged/bin');

// A test that runs at commit inherits the outer commit's `GIT_*` variables,
// which would point these commands at this checkout's index.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

const made: string[] = [];

afterEach(() => {
  for (const dir of made.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function repoWithHook(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-staged-probe-'));
  made.push(dir);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, env, stdio: 'pipe' });
  git('init', '-q', '.');
  git('config', 'user.email', 'probe@example.com');
  git('config', 'user.name', 'probe');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', 'hooks');
  fs.writeFileSync(path.join(dir, 'staged.js'), 'one\n');
  fs.writeFileSync(path.join(dir, 'other.js'), 'one\n');
  // The task writes a file nobody staged, as a parallel session does mid-run.
  fs.writeFileSync(
    path.join(dir, 'task.js'),
    "require('fs').appendFileSync('other.js', 'written during the run\\n');\n",
  );
  fs.writeFileSync(
    path.join(dir, '.lintstagedrc.json'),
    JSON.stringify({ 'staged.js': 'node task.js' }),
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  fs.mkdirSync(path.join(dir, 'hooks'));
  fs.writeFileSync(
    path.join(dir, 'hooks', 'pre-commit'),
    `#!/bin/sh\nexec node "${LINT_STAGED}" --no-revert\n`,
    { mode: 0o755 },
  );
  fs.appendFileSync(path.join(dir, 'staged.js'), 'two\n');
  return dir;
}

describe('lint-staged', () => {
  it.each([
    ['the shared index', {}],
    ['a private index', { GIT_INDEX_FILE: '.git/index.mine' }],
  ])(
    'commits only the staged file through %s',
    (_index, indexEnv: Record<string, string>) => {
      const dir = repoWithHook();
      const git = (...args: string[]) =>
        execFileSync('git', args, {
          cwd: dir,
          env: { ...env, ...indexEnv },
          encoding: 'utf8',
        });
      if (indexEnv.GIT_INDEX_FILE) git('read-tree', 'HEAD');
      git('add', 'staged.js');
      git('commit', '-q', '-m', 'mine');

      expect(git('diff', '--name-only', 'HEAD~1', 'HEAD').trim()).toBe(
        'staged.js',
      );
    },
  );
});
