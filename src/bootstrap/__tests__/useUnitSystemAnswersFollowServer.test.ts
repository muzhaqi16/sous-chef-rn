import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { heldReplicaWrites } from '#replica/heldReplica';
import type { PendingWrite } from '#replica/pendingWrite';
import { useStore } from '#store';
import {
  completeSeed,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useUnitSystemAnswersFollowServer } from '../useUnitSystemAnswersFollowServer';

const PICKER = 'consumptionUnitsForPantryItem({"pantryItemId":"p1"})';

const writes = () => {
  const held = heldReplicaWrites();
  if (!held) throw new Error('the replica is not open');
  return held;
};

/** The person switches to imperial: the account's row shows it at once. */
function switched(): PendingWrite {
  const write: PendingWrite = {
    id: 'write-1',
    operationName: operationNameOf(UpdateUserPreferencesDocument),
    document: UpdateUserPreferencesDocument,
    variables: { input: { regional: { preferredUnitSystem: 'IMPERIAL' } } },
    inputs: {
      userId: 'user-1',
      fields: { preferredUnitSystem: UnitSystem.Imperial },
    },
  };
  writes().begin(write);
  return write;
}

function following() {
  const cache = makeCache();
  cache.restore({ ROOT_QUERY: { __typename: 'Query', [PICKER]: [] } });
  renderHookWithApollo(() => useUnitSystemAnswersFollowServer(), { cache });
  return () => Object.keys(cache.extract().ROOT_QUERY ?? {});
}

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
  seedAccount({
    id: 'user-1',
    settings: { preferredUnitSystem: UnitSystem.Metric },
  });
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('the answers given in the unit system', () => {
  it('stay while a switch waits for the server', () => {
    const fields = following();

    act(() => {
      switched();
    });

    expect(fields()).toContain(PICKER);
  });

  it('go once the server takes the switch', () => {
    const fields = following();
    const write = switched();

    act(() => {
      writes().confirm(
        write.id,
        completeSeed(write.document, write.variables, {
          updateSettings: {
            __typename: 'UpdateSettingsPayload',
            userSettings: {
              id: 'settings-1',
              user: {
                id: 'user-1',
                settings: { preferredUnitSystem: UnitSystem.Imperial },
              },
            },
          },
        }),
      );
    });

    expect(fields()).not.toContain(PICKER);
  });

  it('go when another device’s switch lands, and stay for another setting', () => {
    const fields = following();

    act(() => {
      seedAccount({ id: 'user-1', defaultHomeId: 'home-2' });
    });
    expect(fields()).toContain(PICKER);

    act(() => {
      seedAccount({
        id: 'user-1',
        settings: { preferredUnitSystem: UnitSystem.Imperial },
      });
    });
    expect(fields()).not.toContain(PICKER);
  });
});
