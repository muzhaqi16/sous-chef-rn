// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
/**
 * The memoization ban is two core rules: `no-restricted-imports` sees only a
 * named import, so `React.useMemo` on the default import passes it, and
 * `no-restricted-properties` holds that form. Both lint through the config
 * that ships.
 */
import { Linter } from 'eslint';
import * as typescriptParser from '@typescript-eslint/parser';

const project = require('../../eslint/project.js') as {
  base: { rules: Record<string, never> };
};

const linter = new Linter();

const reportingRules = (code: string) =>
  linter
    .verify(
      code,
      [
        {
          files: ['**/*.tsx'],
          languageOptions: {
            parser: typescriptParser,
            parserOptions: { ecmaFeatures: { jsx: true } },
          },
          rules: {
            'no-restricted-imports':
              project.base.rules['no-restricted-imports'],
            'no-restricted-properties':
              project.base.rules['no-restricted-properties'],
          },
        },
      ],
      'case.tsx',
    )
    .map(message => message.ruleId);

describe('the memoization ban', () => {
  it.each([
    ["import { useMemo } from 'react';", 'no-restricted-imports'],
    ["import { useCallback } from 'react';", 'no-restricted-imports'],
    ["import { memo } from 'react';", 'no-restricted-imports'],
    ['React.useMemo(() => 1, []);', 'no-restricted-properties'],
    ['React.useCallback(() => 1, []);', 'no-restricted-properties'],
    ['export default React.memo(Row);', 'no-restricted-properties'],
  ])('reports %s', (code, rule) => {
    expect(reportingRules(code)).toEqual([rule]);
  });

  it.each([
    "import { useState } from 'react';",
    'React.useState(0);',
    'const value = cache.useMemo;',
  ])('lets %s through', code => {
    expect(reportingRules(code)).toEqual([]);
  });
});
