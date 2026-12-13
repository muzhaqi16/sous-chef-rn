// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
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
const COMPONENT_FILE = 'src/features/pantry/components/BatchListItem.tsx';
const HOOK_BESIDE_COMPONENT =
  'src/features/pantry/components/modals/usePantryActionItem.ts';
const PRESENTATION = 'sous-chef/presentation-imports';
const VIEW_MODEL = 'sous-chef/view-model-imports';
const VERSION = 'sous-chef/no-version-outside-data';
const STORE = 'sous-chef/store-access';
const FAKES = 'sous-chef/test-fakes-edges';
const SUPPORT = 'sous-chef/support-imports';
const GENERATED_TYPE = 'sous-chef/exposes-no-generated-type';
const DATA_MODULE = 'src/entities/pantryItem/pantryItemData.ts';
const SUPPORT_FILE = 'src/utils/formatQuantity.ts';
const APOLLO_MOCK =
  "import { renderWithApollo as x } from '#/test-utils/apolloMockProvider';\nexport const y: unknown = x;\n";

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
    label: 'a helper in src/utils, from the domain',
    filePath: DOMAIN_FILE,
    code: "import { addDaysToKey as x } from '#utils/dateUtils';\nexport const y: unknown = x;\n",
    rule: DOMAIN,
    blocked: true,
  },
  {
    label: "another domain module's helper, from the domain",
    filePath: DOMAIN_FILE,
    code: "import { resolveReadingSystem as x } from '#domain/measure';\nexport const y: unknown = x;\n",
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
  {
    label: 'the replica, from a component',
    filePath: COMPONENT_FILE,
    code: "import { useRow as x } from '#replica/useRow';\nexport const y: unknown = x;\n",
    rule: PRESENTATION,
    blocked: true,
  },
  {
    label: 'Apollo, from a component',
    filePath: COMPONENT_FILE,
    code: "import { useQuery as x } from '@apollo/client/react';\nexport const y: unknown = x;\n",
    rule: PRESENTATION,
    blocked: true,
  },
  {
    label: 'a generated type, from a kit component',
    filePath: 'src/components/atoms/Badge.tsx',
    code: "import type { Unit as X } from '#graphql/generated/schemaTypes';\nexport type Y = X;\n",
    rule: PRESENTATION,
    blocked: true,
  },
  {
    label: 'a domain module, from a component',
    filePath: COMPONENT_FILE,
    code: "import { resolveCurrency as x } from '#domain/money';\nexport const y: unknown = x;\n",
    rule: PRESENTATION,
    blocked: false,
  },
  {
    label: "an entity data module's read hook, from a component",
    filePath: COMPONENT_FILE,
    code: "import { usePantryItem as x } from '#entities/pantryItem/pantryItemData';\nexport const y: unknown = x;\n",
    rule: PRESENTATION,
    blocked: false,
  },
  {
    label: 'the replica, from a hook beside a component (a view model)',
    filePath: HOOK_BESIDE_COMPONENT,
    code: "import { useRow as x } from '#replica/useRow';\nexport const y: unknown = x;\n",
    rule: PRESENTATION,
    blocked: false,
  },
  {
    label: 'the replica, from a hook beside a component',
    filePath: HOOK_BESIDE_COMPONENT,
    code: "import { useRow as x } from '#replica/useRow';\nexport const y: unknown = x;\n",
    rule: VIEW_MODEL,
    blocked: true,
  },
  {
    label: 'Drizzle, from a feature hook',
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: "import { eq as x } from 'drizzle-orm';\nexport const y: unknown = x;\n",
    rule: VIEW_MODEL,
    blocked: true,
  },
  {
    label: 'a row type, from a kit hook',
    filePath: 'src/hooks/ui/tutorialSession.ts',
    code: "import type { PantryItemRow as X } from '#entities/pantryItem/pantryRows.generated';\nexport type Y = X;\n",
    rule: VIEW_MODEL,
    blocked: true,
  },
  {
    label: 'the replica, from a data hook (the data layer)',
    filePath: 'src/hooks/data/replicaState.ts',
    code: "import { useRow as x } from '#replica/useRow';\nexport const y: unknown = x;\n",
    rule: VIEW_MODEL,
    blocked: false,
  },
  {
    label: "an entity's write descriptor, from a feature hook",
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: "import { openPantryItemBatchWrite as x } from '#entities/pantryItem/pantryItemWrites';\nexport const y: unknown = x;\n",
    rule: VIEW_MODEL,
    blocked: true,
  },
  {
    label: "an entity's data module, from a feature hook",
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: "import { usePantryItem as x } from '#entities/pantryItem/pantryItemData';\nexport const y: unknown = x;\n",
    rule: VIEW_MODEL,
    blocked: false,
  },
  {
    label: 'a generated type, from support code',
    filePath: SUPPORT_FILE,
    code: "import type { UnitType as x } from '#graphql/generated/schemaTypes';\nexport type Y = x;\n",
    rule: SUPPORT,
    blocked: true,
  },
  {
    label: 'the replica, from a feature utility',
    filePath: 'src/features/pantry/utils/judgeDeduction.ts',
    code: "import { useRow as x } from '#replica/useRow';\nexport const y: unknown = x;\n",
    rule: SUPPORT,
    blocked: true,
  },
  {
    label: 'a domain type, from support code',
    filePath: SUPPORT_FILE,
    code: "import type { UnitType as x } from '#domain/measure';\nexport type Y = x;\n",
    rule: SUPPORT,
    blocked: false,
  },
  {
    label:
      "Apollo, from a feature's testIDs (support takes what no other role names)",
    filePath: 'src/features/pantry/testIDs.ts',
    code: "import { ApolloClient as x } from '@apollo/client';\nexport const y: unknown = x;\n",
    rule: SUPPORT,
    blocked: true,
  },
  {
    label: 'the replica, from the composition root (no import ban there)',
    filePath: 'src/app/useAppLifecycle.ts',
    code: "import { heldRow as x } from '#replica/useRow';\nexport const y: unknown = x;\n",
    rule: SUPPORT,
    blocked: false,
  },
  {
    label: 'a write, from a feature hook',
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: "import { useLocalWrite as x } from '#apollo/pendingWrites/useLocalWrite';\nexport const y: unknown = x;\n",
    rule: VIEW_MODEL,
    blocked: false,
  },
  {
    label: 'the version lock, read in a component',
    filePath: COMPONENT_FILE,
    code: 'export const y = (row: { version: number }): number => row.version;\n',
    rule: VERSION,
    blocked: true,
  },
  {
    label: 'the version lock, passed from a feature hook',
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: 'export const y = (id: string, version: number) => ({ id, version });\n',
    rule: VERSION,
    blocked: true,
  },
  {
    label: 'the version lock, in a data module',
    filePath: 'src/features/pantry/offline/localWrites.ts',
    code: 'export const y = (row: { version: number }): number => row.version;\n',
    rule: VERSION,
    blocked: false,
  },
  {
    label: "a row type in a component's props",
    filePath: COMPONENT_FILE,
    code: "import type { PantryItemBatchRow as R } from '#entities/pantryItem/pantryRows.generated';\nexport const BatchRow = (props: { batch: R }): string => props.batch.id;\n",
    rule: GENERATED_TYPE,
    blocked: true,
  },
  {
    label: 'a row handed back by a hook beside a component',
    filePath: HOOK_BESIDE_COMPONENT,
    code: "import type { PantryItemRow as R } from '#entities/pantryItem/pantryRows.generated';\ndeclare const row: R | null;\nexport const useStackRow = () => row;\n",
    rule: GENERATED_TYPE,
    blocked: true,
  },
  {
    label: 'a row handed back by a data module',
    filePath: DATA_MODULE,
    code: "import type { PantryItemRow as R } from '#entities/pantryItem/pantryRows.generated';\ndeclare const row: R | null;\nexport const usePantryItem = () => row;\n",
    rule: GENERATED_TYPE,
    blocked: true,
  },
  {
    label: "the app's type, from a data module",
    filePath: DATA_MODULE,
    code: "import type { PantryItem as P } from '#entities/pantryItem/domain/pantryItem';\ndeclare const item: P | null;\nexport const usePantryItem = () => item;\n",
    rule: GENERATED_TYPE,
    blocked: false,
  },
  {
    label: 'a store selector, from a component',
    filePath: COMPONENT_FILE,
    code: "import { useAppStore } from '#store/useAppStore';\nexport const y = (): unknown => useAppStore(state => state);\n",
    rule: STORE,
    blocked: true,
  },
  {
    label: 'Zustand, from a feature hook',
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: "import { useShallow as x } from 'zustand/shallow';\nexport const y: unknown = x;\n",
    rule: STORE,
    blocked: true,
  },
  {
    label: "a store's getState, from a feature hook",
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: "import { useAppStore } from '#store/useAppStore';\nexport const y = (): unknown => useAppStore.getState();\n",
    rule: STORE,
    blocked: true,
  },
  {
    label: 'Zustand, in the store',
    filePath: 'src/store/useAppStore.ts',
    code: "import { useShallow as x } from 'zustand/shallow';\nexport const y: unknown = x;\n",
    rule: STORE,
    blocked: false,
  },
  {
    label: 'an Apollo mock, in a component test',
    filePath: 'src/features/pantry/components/__tests__/PantryContent.test.tsx',
    code: APOLLO_MOCK,
    rule: FAKES,
    blocked: true,
  },
  {
    label: 'the replica, in a component test',
    filePath: 'src/features/pantry/components/__tests__/PantryContent.test.tsx',
    code: "import { heldReplica as x } from '#replica/heldReplica';\nexport const y: unknown = x;\n",
    rule: FAKES,
    blocked: true,
  },
  {
    label: 'a fixture, in a component test',
    filePath: 'src/features/pantry/components/__tests__/PantryContent.test.tsx',
    code: "import { landPantry as x } from '#/test-utils/fixtures/pantryFixtures';\nexport const y: unknown = x;\n",
    rule: FAKES,
    blocked: true,
  },
  {
    label: 'a mocked hook of an operation, in a component test',
    filePath: 'src/features/pantry/components/__tests__/PantryContent.test.tsx',
    code: "jest.mock('#features/pantry/graphql/pantry.generated');\n",
    rule: FAKES,
    blocked: true,
  },
  {
    label: 'a builder, in a component test',
    filePath: 'src/features/pantry/components/__tests__/PantryContent.test.tsx',
    code: "import { aPantry as x } from '#/test-utils/builders/pantry';\nexport const y: unknown = x;\n",
    rule: FAKES,
    blocked: false,
  },
  {
    label: 'an Apollo mock, in a root test',
    filePath: '__tests__/SplashScreen.test.tsx',
    code: APOLLO_MOCK,
    rule: FAKES,
    blocked: true,
  },
  {
    label: 'an Apollo mock, in a replica test (the data layer)',
    filePath: 'src/replica/__tests__/localReplica.test.ts',
    code: APOLLO_MOCK,
    rule: FAKES,
    blocked: false,
  },
  {
    label: 'an Apollo mock, in a feature offline test (the data layer)',
    filePath: 'src/features/pantry/offline/__tests__/rowMutators.test.ts',
    code: APOLLO_MOCK,
    rule: FAKES,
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
