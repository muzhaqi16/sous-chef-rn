import { testRule } from '#/test-utils/eslintRuleTester';

testRule('view-model-imports', {
  valid: [
    "import { usePantryItem } from '#entities/pantryItem/pantryItemData';",
    "import { useQuery } from '@apollo/client/react';",
    "import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';",
    "import { useStacks } from '#features/pantry/offline/useStacks';",
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "import { useOpenPantryItemBatch } from '#entities/pantryItem/pantryItemData';",
  ],
  invalid: [
    { code: "import { useRow } from '#replica/useRow';", errors: ['storage'] },
    {
      code: "import { useRow } from './src/replica/useRow';",
      errors: ['storage'],
    },
    { code: "import { eq } from 'drizzle-orm';", errors: ['storage'] },
    {
      code: "import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';",
      errors: ['storage'],
    },
    {
      code: "import { useAccountRow } from '#entities/user/accountRow';",
      errors: ['entityInternals'],
    },
    {
      code: "import { openPantryItemBatchWrite } from '#entities/pantryItem/pantryItemWrites';",
      errors: ['entityInternals'],
    },
    {
      code: "import { StockDocument } from '#entities/pantryItem/stock.generated';",
      errors: ['entityInternals'],
    },
  ],
});
