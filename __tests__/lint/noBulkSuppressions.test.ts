/**
 * No finding is recorded to be fixed later (CLAUDE.md § How rules are held):
 * the repo holds no ESLint bulk-suppressions file, and no script writes one.
 */
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');

it('holds no eslint-suppressions.json', () => {
  expect(existsSync(path.join(ROOT, 'eslint-suppressions.json'))).toBe(false);
});

it('runs ESLint with no suppression flag', () => {
  const { scripts } = JSON.parse(
    readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
  ) as { scripts: Record<string, string> };
  expect(
    Object.entries(scripts)
      .filter(([, command]) =>
        /--suppress|--suppressions-location/.test(command),
      )
      .map(([name]) => name),
  ).toEqual([]);
});
