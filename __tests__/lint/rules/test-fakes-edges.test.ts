import { testRule } from '#/test-utils/eslintRuleTester';

testRule('test-fakes-edges', {
  valid: [
    "import { installMemoryPlatform } from '#/test-utils/memoryPlatform';",
    "import { render } from '@testing-library/react-native';",
    "import { ApolloClient } from '@apollo/client';",
    "import { aPantry } from '#/test-utils/builders/pantry';",
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "jest.mock('#features/pantry/ui/PackageContentsFields', () => ({}));",
    "const { View } = require('react-native');",
    "const actual = jest.requireActual('#hooks/settings/useMoney');",
  ],
  invalid: [
    {
      code: "import { renderWithApollo } from '#/test-utils/apolloMockProvider';",
      errors: ['apolloMock'],
    },
    {
      code: "import { registerTestClient } from '#/test-utils/registeredClient';",
      errors: ['apolloMock'],
    },
    {
      code: "import { MockLink } from '@apollo/client/testing';",
      errors: ['apolloMock'],
    },
    {
      code: "import { renderWithApollo } from './__tests__/helpers/apolloMockProvider';",
      errors: ['apolloMock'],
    },
    {
      code: "import { heldReplica } from '#replica/heldReplica';",
      errors: ['storage'],
    },
    { code: "import { eq } from 'drizzle-orm';", errors: ['storage'] },
    {
      code: "import type { PantryItemRow } from '#entities/pantryItem/pantryRows.generated';",
      errors: ['storage'],
    },
    {
      code: "import { landPantry } from '#/test-utils/fixtures/pantryFixtures';",
      errors: ['fixture'],
    },
    {
      code: "jest.mock('#/test-utils/fixtures/pantryFixtures');",
      errors: ['fixture'],
    },
    {
      code: "const { heldReplica } = require('#replica/heldReplica');",
      errors: ['storage'],
    },
    {
      code: "jest.mock('@apollo/client/react', () => ({ useQuery: jest.fn() }));",
      errors: ['mockedTransport'],
    },
    {
      code: "jest.mock('#features/pantry/graphql/pantry.generated');",
      errors: ['mockedTransport'],
    },
    {
      code: "jest.mock('#apollo/pendingWrites/useLocalWrite');",
      errors: ['mockedTransport'],
    },
    {
      code: "const actual = jest.requireActual('@apollo/client');",
      errors: ['mockedTransport'],
    },
  ],
});
