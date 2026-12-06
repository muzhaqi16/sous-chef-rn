import { testRule } from '#/test-utils/eslintRuleTester';

testRule('presentation-imports', {
  valid: [
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "import { usePantryItem } from '#features/pantry/hooks/usePantryItem';",
    "import { usePantryItem } from '#entities/pantryItem/pantryItemData';",
    "import { Button } from '#components/atoms/Button';",
    "import { View } from 'react-native';",
    "import { formatMoney } from '#utils/formatters';",
  ],
  invalid: [
    {
      code: "import type { Unit } from '#graphql/generated/schemaTypes';",
      errors: ['generated'],
    },
    {
      code: "import type { Unit } from '#generated/schemaTypes';",
      errors: ['generated'],
    },
    {
      code: "import { PantryDocument } from '#operations/pantry/pantry.generated';",
      errors: ['generated'],
    },
    {
      code: "import type { PantryItemRow } from '#entities/pantryItem/pantryRows.generated';",
      errors: ['generated'],
    },
    {
      code: "export type { Row_Item } from './Row.generated';",
      errors: ['generated'],
    },
    {
      code: "import { useFragment } from '@apollo/client/react';",
      errors: ['apollo'],
    },
    {
      code: "import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';",
      errors: ['apollo'],
    },
    { code: "import { useRow } from '#replica/useRow';", errors: ['dataLayer'] },
    {
      code: "import { useRow } from './src/replica/useRow';",
      errors: ['dataLayer'],
    },
    { code: "import { eq } from 'drizzle-orm';", errors: ['dataLayer'] },
    {
      code: "import { writeItem } from '#entities/pantryItem/cacheWriters';",
      errors: ['dataLayer'],
    },
    {
      code: "import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';",
      errors: ['generated'],
    },
    {
      code: "import { shownStock } from '#entities/pantryItem/stockDisplay';",
      errors: ['dataLayer'],
    },
    {
      code: "import { useReplicaState } from '#hooks/data/useReplicaState';",
      errors: ['dataLayer'],
    },
    {
      code: "import { feed } from '#features/pantry/offline/pantryRowFeed';",
      errors: ['dataLayer'],
    },
  ],
});
