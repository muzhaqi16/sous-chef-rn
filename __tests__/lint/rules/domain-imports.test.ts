import { testRule } from '#/test-utils/eslintRuleTester';

// `allowlist` refuses every library but the pure ones the rule lists.
const options = [{ allowlist: true }];

testRule('domain-imports', {
  valid: [
    "import { resolveCurrency } from '#domain/money';",
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "import { isLow } from '#features/pantry/domain/stock';",
    "import { isLow } from './src/features/pantry/domain/stock';",
    "import { addDays } from 'date-fns';",
    "import type { TranslationKey } from '#i18n/types';",
    // Off until the config sets `allowlist`.
    "import { object } from 'yup';",
    ...[
      "import { addDays } from 'date-fns';",
      "import { addDays } from 'date-fns/addDays';",
      "import Fraction from 'fraction.js';",
      "import { createId } from '@paralleldrive/cuid2';",
      "import { v4 } from 'uuid';",
      "import { resolveCurrency } from '#domain/money';",
      "import { isLow } from './src/features/pantry/domain/stock';",
    ].map(code => ({ code, options })),
  ],
  invalid: [
    {
      code: "import type { Unit } from '#graphql/generated/schemaTypes';",
      errors: ['generated'],
    },
    {
      code: "import type { X } from '#entities/pantryItem/pantryRows.generated';",
      errors: ['generated'],
    },
    {
      code: "import { useAppStore } from '#store/useAppStore';",
      errors: ['outsideDomain'],
    },
    {
      code: "import { requirePlatform } from '#platform/ports';",
      errors: ['outsideDomain'],
    },
    {
      code: "import { firstNonBlank } from '#utils/firstNonBlank';",
      errors: ['outsideDomain'],
    },
    {
      code: "import { formatQuantity } from '#utils/formatQuantity';",
      errors: ['outsideDomain'],
    },
    {
      code: "import { useRow } from './src/replica/useRow';",
      errors: ['outsideDomain'],
    },
    {
      code: "import { usePantry } from '#features/pantry/hooks/usePantry';",
      errors: ['outsideDomain'],
    },
    { code: "export { x } from '#apollo/utils';", errors: ['outsideDomain'] },
    {
      code: "const m = import('#replica/useRow');",
      errors: ['outsideDomain'],
    },
    { code: "import { useState } from 'react';", errors: ['library'] },
    { code: "import { Platform } from 'react-native';", errors: ['library'] },
    {
      code: "import type { ApolloClient } from '@apollo/client';",
      errors: ['library'],
    },
    { code: "import { eq } from 'drizzle-orm';", errors: ['library'] },
    // A denied library keeps its own message with `allowlist` set.
    { code: "import { useState } from 'react';", options, errors: ['library'] },
    ...[
      "import { object } from 'yup';",
      "import type { Schema } from 'yup';",
      "import { produce } from 'immer';",
      "import { jwtDecode } from 'jwt-decode';",
      "import { decode } from 'base-64';",
      "import fs from 'node:fs';",
      "export * from 'lodash';",
      "const m = import('immer');",
    ].map(code => ({ code, options, errors: ['unlistedLibrary'] })),
  ],
});
