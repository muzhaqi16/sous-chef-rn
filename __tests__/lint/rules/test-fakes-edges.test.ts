import { testRule } from '#/test-utils/eslintRuleTester';

testRule('test-fakes-edges', {
  valid: [
    "import { installMemoryPlatform } from '#/test-utils/memoryPlatform';",
    "import { render } from '@testing-library/react-native';",
    "import { ApolloClient } from '@apollo/client';",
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
  ],
});
