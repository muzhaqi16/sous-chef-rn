/**
 * A wrapper built once at module scope keeps its mocks' `partial: true`
 * opt-in through every test in the file, though the global setup's
 * `beforeEach` runs after it. Its own file, as the wrapper is built at module
 * scope.
 */
import { gql } from '@apollo/client';
import {
  createApolloTestWrapper,
  recordMock,
} from '#/test-utils/apolloMockProvider';

const UNITS = gql`
  query HoistedOptInProbeUnits {
    units {
      id
      name
    }
  }
`;

const partial = recordMock(UNITS, {
  data: { units: [{ __typename: 'Unit', id: 'u-1' }] },
  partial: true,
});

// Module scope, before any hook runs.
createApolloTestWrapper({ operationMocks: [partial.mock] });

const exemptions = () =>
  (globalThis as { __apolloPartialFieldExemptions?: Set<string> })
    .__apolloPartialFieldExemptions;

describe('a wrapper built once for the file keeps its opt-in', () => {
  it('reaches the first test', () => {
    expect(exemptions()?.has('Unit.name')).toBe(true);
  });

  it('reaches every later test too', () => {
    expect(exemptions()?.has('Unit.name')).toBe(true);
    // ...and stays as narrow as the payload it was derived from.
    expect(exemptions()?.has('Unit.id')).toBe(false);
  });
});
