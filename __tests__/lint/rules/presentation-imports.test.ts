import { testRule } from '#/test-utils/eslintRuleTester';

// `appClient` also refuses the app's Apollo client, `#app/apolloClient`.
const options = [{ appClient: true }];

testRule('presentation-imports', {
  valid: [
    // Off until the config sets `appClient`.
    "import { client } from '#app/apolloClient';",
    {
      code: "import { useAppLifecycle } from '#app/useAppLifecycle';",
      options,
    },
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
    {
      code: "import { useRow } from '#replica/useRow';",
      errors: ['dataLayer'],
    },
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
      code: "import { heldStack } from '#entities/pantryItem/stockRows';",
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
    ...[
      "import { client } from '#app/apolloClient';",
      "import { client } from './src/app/apolloClient';",
      "export { client } from '#app/apolloClient';",
      "const m = import('#app/apolloClient');",
    ].map(code => ({ code, options, errors: ['appClient'] })),
  ],
});
