import { testRule } from '#/test-utils/eslintRuleTester';

testRule('view-model-imports', {
  valid: [
    "import { usePantryItem } from '#entities/pantryItem/pantryItemData';",
    "import { useQuery } from '@apollo/client/react';",
    "import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';",
    "import { useStacks } from '#features/pantry/offline/useStacks';",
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
  ],
});
