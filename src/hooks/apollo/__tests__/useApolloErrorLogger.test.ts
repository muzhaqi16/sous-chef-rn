'use no memo';

import { renderHook } from '@testing-library/react-native';
import { ApolloClient, ApolloLink, InMemoryCache, gql } from '@apollo/client';
import { InvariantError } from '@apollo/client/utilities/invariant';
import { Observable } from 'rxjs';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { useApolloErrorLogger } from '../useApolloErrorLogger';
import { Telemetry } from '#services/telemetry';
import { recordApiReachability } from '#store/networkAccessors';
import { logger } from '#utils/environment';
import { GetPantryItemDocument } from '#features/pantry/screens/usePantryItemDetailData.generated';
import { operationNameOf } from '#apollo/utils/documentOperation';

const OPERATION = operationNameOf(GetPantryItemDocument);

const THING = gql`
  query Thing {
    thing {
      name
    }
  }
`;

/** The error a watched query still in flight fails with when the store clears. */
async function storeResetError(): Promise<unknown> {
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    link: new ApolloLink(() => new Observable(() => {})),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  let resolveError: (error: unknown) => void = () => {};
  const error = new Promise<unknown>(resolve => {
    resolveError = resolve;
  });
  // A result can arrive synchronously inside `subscribe`, so the subscription
  // is released once the promise settles rather than from the callback.
  const subscription = client
    .watchQuery({ query: THING, fetchPolicy: 'network-only' })
    .subscribe(result => {
      if (result.error) resolveError(result.error);
    });
  client.clearStore().catch(() => {});
  const delivered = await error;
  subscription.unsubscribe();
  return delivered;
}

describe('useApolloErrorLogger', () => {
  // The hook logs through `logger`, which is auto-mocked for every test, so the
  // assertions read its calls rather than the console's. Spying on the console
  // would miss them — and would have to look past the '[WARN]' prefix `logger`
  // prepends, which is what made this test brittle before.
  const warnSpy = logger.warn as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    recordApiReachability(true);
  });

  afterEach(() => {});

  it('does nothing when error is undefined', () => {
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, undefined));

    expect(Telemetry.error).not.toHaveBeenCalled();
    expect(Telemetry.increment).not.toHaveBeenCalled();
  });

  it('reports a graphql error to telemetry', () => {
    const error = { message: 'Something went wrong' };
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, error));

    expect(Telemetry.error).toHaveBeenCalledWith(
      `Apollo query error: ${OPERATION}`,
      expect.objectContaining({
        operation_name: OPERATION,
        error_message: 'Something went wrong',
        error_type: 'graphql',
      }),
    );
  });

  it('increments apollo_client_errors_total counter for graphql errors', () => {
    const error = { message: 'Something went wrong' };
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, error));

    expect(Telemetry.increment).toHaveBeenCalledWith(
      'apollo_client_errors_total',
      1,
      { operation: OPERATION, type: 'graphql' },
    );
  });

  it('reports an Apollo InvariantError as an invariant', () => {
    const error = new InvariantError('Could not identify object {}');
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, error));

    expect(Telemetry.error).toHaveBeenCalledWith(
      `Apollo invariant error: ${OPERATION}`,
      expect.objectContaining({ error_type: 'apollo_invariant' }),
    );
    expect(Telemetry.increment).toHaveBeenCalledWith(
      'apollo_client_errors_total',
      1,
      { operation: OPERATION, type: 'invariant' },
    );
  });

  it('does not classify by message text', () => {
    const error = new Error('Missing field "name" while extracting keyFields');
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, error));

    expect(Telemetry.increment).toHaveBeenCalledWith(
      'apollo_client_errors_total',
      1,
      { operation: OPERATION, type: 'graphql' },
    );
  });

  it('suppresses the dev query-error log once the API is unavailable, but still reports telemetry', () => {
    recordApiReachability(false);
    const error = { message: 'Network request failed' };
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, error));

    const queryWarn = warnSpy.mock.calls.find(
      call => typeof call[0] === 'string' && call[0].includes('Query error'),
    );
    expect(queryWarn).toBeUndefined();
    // Telemetry still fires regardless of reachability.
    expect(Telemetry.error).toHaveBeenCalledWith(
      `Apollo query error: ${OPERATION}`,
      expect.objectContaining({ error_type: 'graphql' }),
    );
  });

  it('still logs an invariant in dev even when the API is unavailable', () => {
    recordApiReachability(false);
    const error = new InvariantError('Cannot automatically merge arrays');
    renderHook(() => useApolloErrorLogger(GetPantryItemDocument, error));

    const invariantWarn = warnSpy.mock.calls.find(
      call =>
        typeof call[0] === 'string' && call[0].includes('Apollo invariant'),
    );
    expect(invariantWarn).toBeDefined();
  });

  it('does not re-report when error stays the same on rerender', () => {
    const error = { message: 'Some error' };
    const { rerender } = renderHook(
      ({ err }: { err: { message: string } | undefined }) =>
        useApolloErrorLogger(GetPantryItemDocument, err),
      { initialProps: { err: error } },
    );

    expect(Telemetry.error).toHaveBeenCalledTimes(1);

    // Same error reference on rerender
    rerender({ err: error });
    expect(Telemetry.error).toHaveBeenCalledTimes(1);
  });

  it('reports nothing for a store cleared under an in-flight query', async () => {
    const error = await storeResetError();
    jest.clearAllMocks();

    renderHook(() =>
      useApolloErrorLogger(
        GetPantryItemDocument,
        error instanceof Error ? error : undefined,
      ),
    );

    expect(Telemetry.error).not.toHaveBeenCalled();
    expect(Telemetry.increment).not.toHaveBeenCalled();
  });
});
