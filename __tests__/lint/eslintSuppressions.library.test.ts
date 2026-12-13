/**
 * Pins what `eslint-suppressions.json` does under the INSTALLED ESLint: a
 * recorded finding passes, one more of it fails, and a suppression that
 * outlives its finding fails until `--prune-suppressions` removes it, so the
 * file only shrinks. `CLAUDE.md` § How rules are held rests on it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';

const ESLINT = path.join(
  __dirname,
  '..',
  '..',
  'node_modules',
  'eslint',
  'bin',
  'eslint.js',
);

let dir = '';

const writeVars = (count: number) => {
  const lines = Array.from({ length: count }, (_, i) => `var v${i} = ${i};`);
  writeFileSync(path.join(dir, 'a.js'), `${lines.join('\n')}\nexport {};\n`);
};

const eslintStatus = (...args: string[]) =>
  spawnSync(process.execPath, [ESLINT, ...args, 'a.js'], {
    cwd: dir,
    encoding: 'utf8',
  }).status;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'eslint-suppressions-'));
  writeFileSync(
    path.join(dir, 'eslint.config.mjs'),
    "export default [{ files: ['**/*.js'], rules: { 'no-var': 'error' } }];\n",
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

it('records the findings it is given', () => {
  writeVars(2);
  expect(eslintStatus('--suppress-rule', 'no-var')).toBe(0);
});

it('passes the findings it recorded', () => {
  writeVars(2);
  expect(eslintStatus()).toBe(0);
});

it('fails a finding beyond the recorded count', () => {
  writeVars(3);
  expect(eslintStatus()).toBe(1);
});

it('fails while a suppression outlives its finding', () => {
  writeVars(0);
  expect(eslintStatus()).toBe(2);
});
