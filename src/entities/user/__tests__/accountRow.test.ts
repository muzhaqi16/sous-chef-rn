import { ApolloClient, ApolloLink, Observable } from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { completeMockedResponse } from '#/test-utils/apolloMockProvider';
import { seedAccount } from '#/test-utils/scopeRowSeed';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { AccountRowDocument, type AccountRowQuery } from '../account.generated';
import { heldAccountRow, rereadAccountRow } from '../accountRow';

/** The account's row as the server answers it, SYSTEM reading as `device`. */
function accountAnswer(device: UnitSystem): Unmasked<AccountRowQuery> {
  const completed = completeMockedResponse({
    request: { query: AccountRowDocument, variables: {} },
    result: {
      data: {
        me: {
          id: 'user-1',
          settings: {
            id: 'settings-1',
            preferredUnitSystem: UnitSystem.System,
            deviceUnitSystem: device,
          },
        },
      },
    },
  }).result as (vars: Record<string, never>) => {
    data: Unmasked<AccountRowQuery>;
  };
  return completed({}).data;
}

describe('rereadAccountRow', () => {
  let answer: (result: ApolloLink.Result | Error) => void;
  let client: ApolloClient;

  beforeEach(() => {
    openReplicaForSeeds();
    client = new ApolloClient({
      cache: makeCache(),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
      link: new ApolloLink(
        () =>
          new Observable(observer => {
            answer = result => {
              if (result instanceof Error) {
                observer.error(result);
                return;
              }
              observer.next(result);
              observer.complete();
            };
          }),
      ),
    });
    seedAccount({
      id: 'user-1',
      settings: {
        __typename: 'UserSettings',
        id: 'settings-1',
        preferredUnitSystem: UnitSystem.System,
        deviceUnitSystem: UnitSystem.Imperial,
      },
    });
  });

  afterEach(() => {
    dropReplicaForSeeds();
  });

  const deviceSystem = () =>
    heldAccountRow('user-1')?.settings?.deviceUnitSystem;

  it('keeps the settings readable until the new answer lands over them', async () => {
    const refreshed = rereadAccountRow(client);
    expect(deviceSystem()).toBe(UnitSystem.Imperial);

    answer({ data: accountAnswer(UnitSystem.Metric) });

    await expect(refreshed).resolves.toMatchObject({ id: 'user-1' });
    expect(deviceSystem()).toBe(UnitSystem.Metric);
  });

  it('keeps the last known system when the re-read fails', async () => {
    const refreshed = rereadAccountRow(client);
    answer(new Error('Network request failed'));

    await expect(refreshed).resolves.toBeNull();
    expect(deviceSystem()).toBe(UnitSystem.Imperial);
  });
});
