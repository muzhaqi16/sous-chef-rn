import { testRule } from '#/test-utils/eslintRuleTester';

// `appClient` also refuses the app's Apollo client, `#app/apolloClient`.
const options = [{ appClient: true }];

testRule('support-imports', {
  valid: [
    // Off until the config sets `appClient`.
    "import { client } from '#app/apolloClient';",
    {
      code: "import { useAppLifecycle } from '#app/useAppLifecycle';",
      options,
    },
    "import type { Measure } from '#domain/measure';",
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "import { usePantryItem } from '#entities/pantryItem/pantryItemData';",
    "import { formatDate } from '#utils/dateUtils';",
    "import { useStoredCurrency } from '#store/useAppStore';",
  ],
  invalid: [
    {
      code: "import { UnitType } from '#graphql/generated/schemaTypes';",
      errors: ['generated'],
    },
    {
      code: "import type { PantryItemRow } from '#entities/pantryItem/pantryRows.generated';",
      errors: ['generated'],
    },
    {
      code: "import { useQuery } from '@apollo/client/react';",
      errors: ['apollo'],
    },
    {
      code: "import { isApiUnavailable } from '#apollo/apiAvailability';",
      errors: ['apollo'],
    },
    {
      code: "import { heldReplica } from '#replica/heldReplica';",
      errors: ['dataLayer'],
    },
    { code: "import { eq } from 'drizzle-orm';", errors: ['dataLayer'] },
    {
      code: "import { useAccountRow } from '#entities/account/accountRow';",
      errors: ['dataLayer'],
    },
    {
      code: "import { pantryRowFeed } from '#features/pantry/offline/pantryRowFeed';",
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
