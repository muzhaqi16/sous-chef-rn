/**
 * Pins what `noInlineConfig` does under the INSTALLED ESLint: a disable
 * comment silences nothing, and ESLint reports the comment itself as a
 * warning, which `--max-warnings 0` fails. `docs/rules/README.md` rests on it.
 */
import { Linter } from 'eslint';

const linter = new Linter({ configType: 'flat' });

const findings = (code: string) =>
  linter
    .verify(
      code,
      [
        {
          linterOptions: { noInlineConfig: true },
          rules: { 'no-var': 'error' },
        },
      ],
      'a.js',
    )
    .map(({ line, ruleId, severity }) => ({ line, ruleId, severity }));

it.each([
  ['the next line', '// eslint-disable-next-line no-var -- why\nvar a = 1;\n'],
  ['the whole file', '/* eslint-disable */\nvar a = 1;\n'],
])(
  'reports both a comment disabling %s and the finding it names',
  (_scope, code) => {
    expect(findings(code)).toEqual([
      { line: 1, ruleId: null, severity: 1 },
      { line: 2, ruleId: 'no-var', severity: 2 },
    ]);
  },
);
