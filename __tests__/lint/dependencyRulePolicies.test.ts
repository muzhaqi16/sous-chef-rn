/**
 * The dependency rule, exercised through the config that ships: each case
 * lints synthetic text at a real file's path, so the scopes in
 * `eslint/project.js` are what is tested. The Node API applies no bulk
 * suppressions, so a finding older than a rule still shows here.
 */
import { runInNode } from '#/test-utils/runInNode';

type Case = {
  label: string;
  filePath: string;
  code: string;
  rule: string;
  blocked: boolean;
};

const DOMAIN_FILE = 'src/domain/money.ts';
const DOMAIN = 'sous-chef/domain-imports';

const CASES: Case[] = [
  {
    label: 'a generated type, from the domain',
    filePath: DOMAIN_FILE,
    code: "import type { Unit as X } from '#graphql/generated/schemaTypes';\nexport type Y = X;\n",
    rule: DOMAIN,
    blocked: true,
  },
  {
    label: 'Apollo, from the domain',
    filePath: DOMAIN_FILE,
    code: "import type { ApolloClient as X } from '@apollo/client';\nexport type Y = X;\n",
    rule: DOMAIN,
    blocked: true,
  },
  {
    label: 'the store, from the domain',
    filePath: DOMAIN_FILE,
    code: "import { useAppStore as x } from '#store/useAppStore';\nexport const y: unknown = x;\n",
    rule: DOMAIN,
    blocked: true,
  },
  {
    label: 'a pure helper, from the domain',
    filePath: DOMAIN_FILE,
    code: "import { addDaysToKey as x } from '#utils/dateUtils';\nexport const y: unknown = x;\n",
    rule: DOMAIN,
    blocked: false,
  },
  {
    label: 'a generated type, from a data module (no domain rule there)',
    filePath: 'src/features/pantry/offline/localWrites.ts',
    code: "import type { Unit as X } from '#graphql/generated/schemaTypes';\nexport type Y = X;\n",
    rule: DOMAIN,
    blocked: false,
  },
];

/**
 * The composed config loads ESM-only graphql-eslint dependencies Jest cannot
 * transform, so it runs in a plain Node process.
 */
const lint = (cases: Case[]) =>
  runInNode<Array<{ label: string; parseError: boolean; blocked: boolean }>>(`
    const { ESLint } = require('eslint');
    const eslint = new ESLint();
    const cases = ${JSON.stringify(cases)};
    (async () => {
      const out = [];
      for (const c of cases) {
        const [result] = await eslint.lintText(c.code, { filePath: c.filePath });
        out.push({
          label: c.label,
          parseError: result.messages.some(m => !m.ruleId),
          blocked: result.messages.some(m => m.ruleId === c.rule),
        });
      }
      report(out);
    })();
  `);

describe('dependency rule', () => {
  const results = lint(CASES);

  it('parses every case, so none passes vacuously', () => {
    expect(results.filter(r => r.parseError).map(r => r.label)).toEqual([]);
    expect(results).toHaveLength(CASES.length);
  });

  it('blocks and allows exactly what each scope says', () => {
    expect(results.map(r => ({ label: r.label, blocked: r.blocked }))).toEqual(
      CASES.map(c => ({ label: c.label, blocked: c.blocked })),
    );
  });
});
