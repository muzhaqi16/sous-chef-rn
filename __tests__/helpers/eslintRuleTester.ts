import { RuleTester } from 'eslint';
import type { Rule } from 'eslint';
import * as typescriptParser from '@typescript-eslint/parser';
import path from 'node:path';

const tester = new RuleTester({
  languageOptions: {
    parser: typescriptParser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

type RuleOptions = unknown[];

interface RuleCases {
  /**
   * A bare string runs with the rule's default options. `filename` is for a
   * rule that reads the file's path.
   */
  valid: Array<
    string | { code: string; options?: RuleOptions; filename?: string }
  >;
  invalid: Array<{
    code: string;
    errors: string[];
    options?: RuleOptions;
    filename?: string;
    /** What the rule's fix leaves; null when it offers none. */
    output?: string | null;
  }>;
}

const casesFor = (cases: RuleCases, filename: string) => ({
  valid: cases.valid.map(entry =>
    typeof entry === 'string'
      ? { code: entry, filename }
      : { filename, ...entry },
  ),
  invalid: cases.invalid.map(({ errors, options, output, ...entry }) => ({
    filename,
    ...entry,
    ...(options ? { options } : {}),
    ...(output === undefined ? {} : { output }),
    errors: errors.map(messageId => ({ messageId })),
  })),
});

/** Runs a `sous-chef/*` rule from eslint/plugin/rules; every case parses as `.tsx`. */
export function testRule(name: string, cases: RuleCases) {
  const rule = require(`../../eslint/plugin/rules/${name}`) as Rule.RuleModule;
  tester.run(name, rule, casesFor(cases, 'case.tsx'));
}

const ROOT = path.join(__dirname, '..', '..');

const typedTester = new RuleTester({
  languageOptions: {
    parser: typescriptParser,
    parserOptions: {
      ecmaFeatures: { jsx: true },
      projectService: { allowDefaultProject: ['*.ts', '*.tsx'] },
      tsconfigRootDir: ROOT,
    },
  },
});

/** Like {@link testRule}, for a rule that reads types; cases parse as `.ts` unless given `tsx`. */
export function testTypedRule(
  name: string,
  cases: RuleCases,
  extension: 'ts' | 'tsx' = 'ts',
) {
  const rule = require(`../../eslint/plugin/rules/${name}`) as Rule.RuleModule;
  typedTester.run(
    name,
    rule,
    casesFor(cases, path.join(ROOT, `typed-rule-case.${extension}`)),
  );
}
