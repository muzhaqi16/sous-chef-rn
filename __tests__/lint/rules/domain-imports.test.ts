import { testRule } from '#/test-utils/eslintRuleTester';

testRule('domain-imports', {
  valid: [
    "import { resolveCurrency } from '#domain/money';",
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "import { isLow } from '#features/pantry/domain/stock';",
    "import { isLow } from './src/features/pantry/domain/stock';",
    "import { addDays } from 'date-fns';",
    "import type { TranslationKey } from '#i18n/types';",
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
  ],
});
