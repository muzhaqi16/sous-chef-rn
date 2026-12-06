/**
 * `eslint-suppressions.json` only shrinks. Against a base (`SUPPRESSIONS_BASE`,
 * else HEAD), a file's count for a rule rises only beside a change to that
 * rule: its source, or a line of `eslint/` naming it. A count that swaps one
 * finding for another inside one file and rule is not seen here.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

type Counts = Record<string, Record<string, { count: number }>>;

const ROOT = path.join(__dirname, '..', '..');
const FILE = 'eslint-suppressions.json';
const BASE = process.env.SUPPRESSIONS_BASE || 'HEAD';

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

const parse = (json: string): Counts => JSON.parse(json) as Counts;

const current = parse(readFileSync(path.join(ROOT, FILE), 'utf8'));

// A base with no suppressions file (before the first rule) holds none.
const readBase = (): Counts => {
  const listed = git('ls-tree', '--name-only', BASE, '--', FILE).trim();
  return listed ? parse(git('show', `${BASE}:${FILE}`)) : {};
};

const ruleChanged = (rule: string): boolean => {
  const name = rule.replace(/^sous-chef\//, '');
  const source = `eslint/plugin/rules/${name}.js`;
  if (git('diff', '--name-only', BASE, '--', source).trim()) return true;
  return git('diff', '-U0', BASE, '--', 'eslint/')
    .split('\n')
    .some(line => /^[+-][^+-]/.test(line) && line.includes(rule));
};

// A deletion not yet committed keeps its entry until the commit that deletes it.
it('names only files that exist or are still tracked', () => {
  const tracked = new Set(
    git('ls-files', '--', ...Object.keys(current)).split('\n'),
  );
  expect(
    Object.keys(current).filter(
      file => !existsSync(path.join(ROOT, file)) && !tracked.has(file),
    ),
  ).toEqual([]);
});

it('rises for a file and rule only beside a change to that rule', () => {
  const base = readBase();
  const risen = Object.entries(current).flatMap(([file, byRule]) =>
    Object.entries(byRule)
      .filter(([rule, { count }]) => count > (base[file]?.[rule]?.count ?? 0))
      .map(([rule]) => ({ file, rule })),
  );
  const unchangedRules = new Set(
    [...new Set(risen.map(({ rule }) => rule))].filter(
      rule => !ruleChanged(rule),
    ),
  );
  expect(risen.filter(({ rule }) => unchangedRules.has(rule))).toEqual([]);
});
