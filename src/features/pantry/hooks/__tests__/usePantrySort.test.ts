import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import {
  PantrySortDirection,
  PantrySortOption,
} from '#features/pantry/domain/pantrySort';
import { usePantrySort } from '../usePantrySort';

describe('usePantrySort', () => {
  it("reads the account's order", () => {
    const { result } = renderHookOnDevice(usePantrySort, {
      seed: [
        anAccount({
          settings: {
            pantryItemOrder: { field: 'EXPIRES_ON', direction: 'ASC' },
          },
        }),
      ],
    });

    expect(result.current).toMatchObject({
      option: PantrySortOption.EXPIRY,
      direction: PantrySortDirection.ASC,
    });
  });

  it('reads the newest first while the account has no settings', () => {
    const { result } = renderHookOnDevice(usePantrySort, {
      seed: [anAccount({ settings: null })],
    });

    expect(result.current).toMatchObject({
      option: PantrySortOption.RECENT,
      direction: PantrySortDirection.DESC,
    });
  });

  describe('changed offline', () => {
    beforeEach(() => {
      jest.useRealTimers();
    });

    afterEach(() => {
      useStore.setState({ isOnline: true, apiReachable: null });
    });

    it('shows the last change at once and sends only it', async () => {
      const server = new EdgeServer().answers(UpdateUserPreferencesDocument, {
        updateSettings: {
          __typename: 'UpdateSettingsPayload',
          userSettings: { __typename: 'UserSettings', id: 'settings-1' },
        },
      });
      const { result } = renderHookOnDevice(usePantrySort, {
        seed: [anAccount({ id: 'user-1' })],
        link: server.link,
        realLinks: true,
      });
      act(() => {
        useStore.setState({ isOnline: false, apiReachable: null });
      });

      await act(async () => {
        result.current.setSort({
          option: PantrySortOption.NAME,
          direction: PantrySortDirection.ASC,
        });
      });
      await act(async () => {
        result.current.setSort({
          option: PantrySortOption.EXPIRY,
          direction: PantrySortDirection.DESC,
        });
      });
      expect(result.current).toMatchObject({
        option: PantrySortOption.EXPIRY,
        direction: PantrySortDirection.DESC,
      });

      act(() => {
        useStore.setState({ isOnline: true, apiReachable: true });
      });
      await queueDrained();

      expect(server.requestsFor(UpdateUserPreferencesDocument)).toEqual([
        {
          input: {
            pantry: {
              pantryItemOrder: { field: 'EXPIRES_ON', direction: 'DESC' },
            },
          },
        },
      ]);
    });
  });
});
