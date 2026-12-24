import { testRule } from '#/test-utils/eslintRuleTester';

// `cacheAndRows` also refuses Apollo's client-side API, `src/apollo`, the app's
// client and the helpers that seed rows or read the cache.
const options = [{ cacheAndRows: true }];

testRule('test-fakes-edges', {
  valid: [
    "import { installMemoryPlatform } from '#/test-utils/memoryPlatform';",
    "import { render } from '@testing-library/react-native';",
    "import { ApolloClient } from '@apollo/client';",
    "import { aPantry } from '#/test-utils/builders/pantry';",
    "import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';",
    "jest.mock('#features/catalog/ui/PackageContentsFields', () => ({}));",
    "const { View } = require('react-native');",
    "const actual = jest.requireActual('#hooks/settings/useMoney');",
    // Off until the config sets `cacheAndRows`.
    "import { InMemoryCache } from '@apollo/client';",
    "import { landListRows } from '#/test-utils/listRowSeed';",
    // The edge a test answers at, a client, and types stay allowed.
    ...[
      "import { ApolloClient, ApolloLink, Observable, gql } from '@apollo/client';",
      "import { CombinedGraphQLErrors } from '@apollo/client';",
      "import { ServerError } from '@apollo/client/errors';",
      "import { HttpLink } from '@apollo/client/link/http';",
      "import { getMainDefinition } from '@apollo/client/utilities';",
      "import type { ApolloCache, InMemoryCache } from '@apollo/client';",
      "import { type ApolloCache } from '@apollo/client';",
      "import type { QueuedMutation } from '#apollo/offlineQueue/types';",
      "import { withDeadline, WAIT_MS } from '#/test-utils/cacheWaits';",
      "import { operationLog } from '#/test-utils/operationLog';",
      "import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';",
      "const { View } = require('react-native');",
    ].map(code => ({ code, options })),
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
    // With `cacheAndRows`: the cache or the client, built or read by hand.
    ...[
      "import { InMemoryCache } from '@apollo/client';",
      "import { ApolloClient, InMemoryCache } from '@apollo/client';",
      "import * as apollo from '@apollo/client';",
      "import { ApolloProvider } from '@apollo/client/react';",
      "import { useApolloClient } from '@apollo/client/react';",
      "import { makeCache } from '#apollo/cache';",
      "import { makeCache } from './src/apollo/cache';",
      "import { client } from '#app/apolloClient';",
      "export { makeCache } from '#apollo/cache';",
      "const { makeCache } = require('#apollo/cache');",
      "const m = import('#app/apolloClient');",
    ].map(code => ({ code, options, errors: ['client'] })),
    // The helpers that land stored rows or queued mutations.
    ...[
      "import { landListRows } from '#/test-utils/listRowSeed';",
      "import { createNodeRowDatabase } from '#/test-utils/nodeRowDatabase';",
      "import { makeQueuedMutation } from './__tests__/helpers/queuedMutation';",
      "import { seedAccount } from '#/test-utils/scopeRowSeed';",
      "jest.mock('#/test-utils/listRowSeed');",
      "const seed = require('#/test-utils/listRowSeed');",
    ].map(code => ({ code, options, errors: ['rowHelper'] })),
    // Reading what the cache holds.
    ...[
      "import { cacheShows } from '#/test-utils/cacheWaits';",
      "import { screenShows, withDeadline } from '#/test-utils/cacheWaits';",
      "import * as waits from '#/test-utils/cacheWaits';",
    ].map(code => ({ code, options, errors: ['cacheRead'] })),
    // A transport mock keeps its own message.
    {
      code: "jest.mock('#apollo/cache');",
      options,
      errors: ['mockedTransport'],
    },
  ],
});
