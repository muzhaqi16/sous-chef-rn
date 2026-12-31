// Kept rule test (lint config): docs/rules/README.md § Kept rule tests.
/**
 * The layer boundary, exercised through the config that ships: a core file
 * imports only core and the allowed packages, type imports included, each part
 * of it only the parts before it, and names no host-only global. Each case
 * lints synthetic text at a real file's path, so the type-aware parser has it
 * in the program; a case that fails to parse would pass vacuously.
 */
import { runInNode } from '#/test-utils/runInNode';

type Case = {
  label: string;
  filePath: string;
  code: string;
  blocked: boolean;
};

const VALUE_USE = 'export const y: unknown = x;\n';
const CORE_FILE = 'src/utils/formatQuantity.ts';
const STATIC_MANIFEST = 'src/features/pantry/manifest.static.ts';
const MOBILE_FILE = 'src/app/useAppLifecycle.ts';

const CASES: Case[] = [
  {
    label: 'react-native, from core',
    filePath: CORE_FILE,
    code: `import { Platform as x } from 'react-native';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a mobile file, imported as a TYPE, from core',
    filePath: CORE_FILE,
    code: "import type { ToastPresenter as X } from '#components/molecules/Toast';\nexport type Y = X;\n",
    blocked: true,
  },
  {
    label: 'a package outside the core allow-list, from core',
    filePath: CORE_FILE,
    code: `import { createMMKV as x } from 'react-native-mmkv';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a mobile file, loaded by dynamic import, from core',
    filePath: CORE_FILE,
    code: "export const y = (): Promise<unknown> => import('#components/molecules/Toast');\n",
    blocked: true,
  },
  {
    label: 'a mobile file, re-exported by name, from core',
    filePath: CORE_FILE,
    code: "export type { ToastPresenter } from '#components/molecules/Toast';\n",
    blocked: true,
  },
  {
    label: 'a mobile file, re-exported whole, from core',
    filePath: CORE_FILE,
    code: "export * from '#components/molecules/Toast';\n",
    blocked: true,
  },
  {
    label: 'a host-only global, in core',
    filePath: CORE_FILE,
    code: 'export const y: unknown = window;\n',
    blocked: true,
  },
  {
    label: "Node's process, in core",
    filePath: CORE_FILE,
    code: 'export const y: unknown = process.env;\n',
    blocked: true,
  },
  {
    label: 'an idle callback Safari lacks, in core',
    filePath: CORE_FILE,
    code: 'export const y = requestIdleCallback(() => {});\n',
    blocked: true,
  },
  ...['fs', 'node:fs', 'crypto', 'node:crypto'].map(builtin => ({
    label: `Node's ${builtin}, from core`,
    filePath: CORE_FILE,
    code: `import * as x from '${builtin}';\n${VALUE_USE}`,
    blocked: true,
  })),
  {
    label: "Node's node:fs, from mobile",
    filePath: MOBILE_FILE,
    code: `import * as x from 'node:fs';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'an allowed package, from core',
    filePath: CORE_FILE,
    code: `import x from 'i18next';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'a core file, from core',
    filePath: CORE_FILE,
    code: `import { requirePlatform as x } from '#platform/install';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'globalThis, in core',
    filePath: CORE_FILE,
    code: 'export const y: unknown = globalThis;\n',
    blocked: false,
  },
  {
    label: 'a screen, from a static manifest',
    filePath: STATIC_MANIFEST,
    code: `import { PantryMain as x } from './screens/PantryMain';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'React, from the launch path',
    filePath: STATIC_MANIFEST,
    code: `import { useState as x } from 'react';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a core module off the launch path, from a static manifest',
    filePath: STATIC_MANIFEST,
    code: `import { cacheFieldPolicies as x } from '#apollo/cacheFieldPolicies';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'the generated schema types, from i18n init',
    filePath: 'src/i18n/featureLocales.ts',
    code: "import type { Unit as X } from '#graphql/generated/schemaTypes';\nexport type Y = X;\n",
    blocked: true,
  },
  {
    label: "a static manifest's own copy",
    filePath: STATIC_MANIFEST,
    code: `import x from './locales/en.json';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'a file of a folder no layer entry names, from core',
    filePath: CORE_FILE,
    code: `import { PANTRY_TEST_IDS as x } from '#features/pantry/testIDs';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'the store, from a domain rule',
    filePath: 'src/domain/money.ts',
    code: `import { useStore as x } from '#store/useAppStore';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'a helper, from the ground, as a TYPE',
    filePath: 'src/platform/ports.ts',
    code: "import type { ShownUnit as X } from '#utils/formatQuantity';\nexport type Y = X;\n",
    blocked: true,
  },
  {
    label: 'a service, from a helper',
    filePath: CORE_FILE,
    code: `import { alertService as x } from '#services/alertService';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "a feature's public hook, from the store",
    filePath: 'src/store/displayStore.ts',
    code: `import { usePantryIntake as x } from '#features/pantry/hooks/usePantryIntake';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "a feature's domain type, from a service",
    filePath: 'src/services/authService.ts',
    code: "import type { Credentials as X } from '#features/auth/domain/credentials';\nexport type Y = X;\n",
    blocked: false,
  },
  {
    label: 'the start-up, from a feature',
    filePath: 'src/features/pantry/hooks/usePantryIntake.ts',
    code: `import { startCore as x } from '#bootstrap/startCore';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: 'the features’ list, from a file that reads it',
    filePath: 'src/apollo/cache.ts',
    code: `import { FEATURE_TYPE_POLICIES as x } from '#features/registry.cache';\n${VALUE_USE}`,
    blocked: false,
  },
  {
    label: 'the features’ list, from another file of the data part',
    filePath: 'src/apollo/client.ts',
    code: `import { FEATURE_TYPE_POLICIES as x } from '#features/registry.cache';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "Apollo's useMutation, from a mobile file",
    filePath: MOBILE_FILE,
    code: `import { useMutation as x } from '@apollo/client/react';\n${VALUE_USE}`,
    blocked: true,
  },
  {
    label: "Apollo's useMutation, from core",
    filePath: CORE_FILE,
    code: `import { useMutation as x } from '@apollo/client/react';\n${VALUE_USE}`,
    blocked: false,
  },
];

const LAYER_RULES = ['boundaries/dependencies', 'no-restricted-globals'];

/**
 * The composed config loads ESM-only graphql-eslint dependencies Jest cannot
 * transform, so it runs in a plain Node process.
 */
const lint = (cases: Case[]) => {
  const script = `
    const { ESLint } = require('eslint');
    const eslint = new ESLint();
    const cases = ${JSON.stringify(cases)};
    const rules = ${JSON.stringify(LAYER_RULES)};
    (async () => {
      const out = [];
      for (const c of cases) {
        const [result] = await eslint.lintText(c.code, { filePath: c.filePath });
        out.push({
          label: c.label,
          parseError: result.messages.some(m => !m.ruleId),
          blocked: result.messages.some(m => rules.includes(m.ruleId)),
        });
      }
      report(out);
    })();
  `;
  return runInNode<
    Array<{
      label: string;
      parseError: boolean;
      blocked: boolean;
    }>
  >(script);
};

describe('layer boundary', () => {
  const results = lint(CASES);

  it('parses every case, so none passes vacuously', () => {
    expect(results.filter(r => r.parseError).map(r => r.label)).toEqual([]);
    expect(results).toHaveLength(CASES.length);
  });

  it('blocks and allows exactly what the layer policy says', () => {
    expect(results.map(r => ({ label: r.label, blocked: r.blocked }))).toEqual(
      CASES.map(c => ({ label: c.label, blocked: c.blocked })),
    );
  });
});
