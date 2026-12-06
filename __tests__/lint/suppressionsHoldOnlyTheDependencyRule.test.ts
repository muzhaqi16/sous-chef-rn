/**
 * `eslint-suppressions.json` is the one allowlist (CLAUDE.md § How rules are
 * held): it records the dependency rule's findings older than its rules, and
 * never another rule's. ESLint itself fails a suppression that matches
 * nothing, so the file only shrinks.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const DEPENDENCY_RULES = [
  'sous-chef/domain-imports',
  'sous-chef/presentation-imports',
  'sous-chef/view-model-imports',
  'sous-chef/support-imports',
  'sous-chef/exposes-no-generated-type',
  'sous-chef/no-version-outside-data',
  'sous-chef/store-access',
  'sous-chef/test-fakes-edges',
  'sous-chef/test-mocks-only-edges',
];

const suppressions = JSON.parse(
  readFileSync(
    path.join(__dirname, '..', '..', 'eslint-suppressions.json'),
    'utf8',
  ),
) as Record<string, Record<string, { count: number }>>;

it('holds only findings of the dependency rule', () => {
  const rules = new Set(
    Object.values(suppressions).flatMap(byRule => Object.keys(byRule)),
  );
  expect([...rules].filter(rule => !DEPENDENCY_RULES.includes(rule))).toEqual(
    [],
  );
});
