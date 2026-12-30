jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import React from 'react';
import { ServerError } from '@apollo/client/errors';
import { act, screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { signedInFromThePhone } from '#/test-utils/builders/deviceProfile';
import { takingUploads } from '#/test-utils/builders/deviceUpload';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { AccountRowDocument } from '#entities/account/account.generated';
import { UpdateUserProfileDocument } from '#operations/auth/user.generated';
import { AddDietaryRestrictionDocument } from '#operations/user/user.generated';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { storedDeviceProfile } from '#store/deviceProfile';
import { storage } from '#store/deviceStorage';
import { DEVICE_PROFILE_KEY } from '#store/persistedKeys';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { DeviceUploadScreen } from '../DeviceUploadScreen';

const t = translateIn('auth');

const EMAIL = 'ada@example.com';

/** Signed in to `account`, from a phone holding a list of its own. */
const signedInWithAList = (
  account: 'new' | 'existing',
  more: readonly Seed[],
): readonly Seed[] => [
  aShoppingList({
    id: 'list-1',
    name: 'Weekend',
    lines: [aListLine({ id: 'line-1', name: 'Milk' })],
  }),
  ...more,
  signedInFromThePhone({ account }),
  {
    land() {
      useStore.setState(state => ({
        user: state.user && { ...state.user, email: EMAIL },
        deviceUpload: {
          account,
          stage: account === 'new' ? 'sending' : 'asking',
        },
      }));
    },
  },
];

const answering = () =>
  takingUploads(new EdgeServer()).answers(AccountRowDocument, {
    me: { id: 'user-1' },
  });

async function arrive(
  account: 'new' | 'existing',
  server = answering(),
  more: readonly Seed[] = [],
) {
  renderOnDevice(<DeviceUploadScreen />, {
    seed: signedInWithAList(account, more),
    link: server.link,
    realLinks: true,
  });
  await act(async () => undefined);
  return server;
}

const listsSent = (server: EdgeServer) =>
  server.requestsFor(CreateShoppingListDocument).length;

/** The way out: before anything is sent, then only while adding isn't moving. */
const signOutButton = () => screen.queryByText(t('deviceUpload.signOut'));

const expectMoving = () => {
  expect(screen.getByText(t('deviceUpload.sendingTitle'))).toBeVisible();
  expect(signOutButton()).toBeNull();
};

beforeEach(() => {
  jest.clearAllMocks();
  memoryKeychain.reset();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('DeviceUploadScreen', () => {
  describe('for an account it didn’t sign up', () => {
    it('asks first, naming the account, and sends nothing yet', async () => {
      const server = await arrive('existing');

      expect(
        screen.getByText(t('deviceUpload.askTitle', { email: EMAIL })),
      ).toBeVisible();
      expect(listsSent(server)).toBe(0);
    });

    it('lets them out of it, with the phone’s data kept for the next account', async () => {
      const server = await arrive('existing');

      await userEvent.press(screen.getByText(t('deviceUpload.signOut')));

      expect(useStore.getState().user).toBeNull();
      expect(useStore.getState().deviceProfile?.id).toBe('device-1');
      expect(storedDeviceProfile()?.leaving).toBeUndefined();
      expect(listsSent(server)).toBe(0);
    });

    it('adds the phone’s data once told to', async () => {
      const server = await arrive('existing');

      await userEvent.press(screen.getByText(t('deviceUpload.add')));
      await server.answered(AddItemToShoppingListDocument);
      await act(async () => undefined);

      expect(listsSent(server)).toBe(1);
      expect(screen.getByText(t('deviceUpload.doneTitle'))).toBeVisible();
    });

    it('deletes the phone’s data only once the person confirms', async () => {
      const alert = jest.spyOn(alertService, 'alert');
      const server = await arrive('existing');

      await userEvent.press(screen.getByText(t('deviceUpload.leave')));

      expect(alert).toHaveBeenCalledWith(
        t('deviceUpload.leaveTitle'),
        t('withoutAccount.deleteBody'),
        expect.any(Array),
      );
      expect(storedDeviceProfile()).not.toBeNull();

      const [, , buttons] = alert.mock.calls[0] ?? [];
      await act(async () => {
        buttons?.find(({ style }) => style === 'destructive')?.onPress?.();
      });

      expect(storedDeviceProfile()).toBeNull();
      expect(useStore.getState().deviceUpload).toBeNull();
      expect(listsSent(server)).toBe(0);
    });
  });

  describe('sending', () => {
    it('shows how far it has got', async () => {
      const server = await arrive(
        'new',
        answering().holds(AddItemToShoppingListDocument),
      );

      expectMoving();
      expect(
        screen.getByLabelText(
          t('deviceUpload.progress', { answered: 1, total: 2 }),
        ),
      ).toBeVisible();

      await server.release(AddItemToShoppingListDocument);

      expect(
        await screen.findByText(t('deviceUpload.doneTitle')),
      ).toBeVisible();
    });

    it('says it goes on once the phone is back online, and does', async () => {
      const server = await arrive(
        'new',
        answering()
          .fails(
            CreateShoppingListDocument,
            new NetworkRequestError('Network request failed'),
            { times: 1 },
          )
          .holds(CreateShoppingListDocument, { times: 1 })
          .holds(AddItemToShoppingListDocument),
      );
      server.health('down');
      act(() => {
        useStore.setState({ isOnline: false, apiReachable: null });
      });
      await server.release(CreateShoppingListDocument);

      expect(await screen.findByText(t('deviceUpload.waiting'))).toBeVisible();
      expect(signOutButton()).toBeVisible();

      server.health('up');
      act(() => {
        useStore.setState({ isOnline: true, apiReachable: true });
      });
      await server.receives(AddItemToShoppingListDocument);
      expectMoving();
      await server.release(AddItemToShoppingListDocument);

      expect(
        await screen.findByText(t('deviceUpload.doneTitle')),
      ).toBeVisible();
      expect(listsSent(server)).toBe(2);
    });

    it('offers to sign out while the account keeps failing one thing, and keeps the phone’s data', async () => {
      jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      const server = await arrive(
        'new',
        answering().fails(
          CreateShoppingListDocument,
          new ServerError('HTTP', {
            response: new Response('', { status: 503 }),
            bodyText: '',
          }),
        ),
      );
      expectMoving();

      await act(() => jest.advanceTimersByTimeAsync(10_000));

      expect(screen.getByText(t('deviceUpload.stuck'))).toBeVisible();

      await user.press(screen.getByText(t('deviceUpload.signOut')));
      // Counted once signed out: a retry can come due during the press.
      const tries = listsSent(server);
      await act(() => jest.advanceTimersByTimeAsync(120_000));

      expect(useStore.getState().user).toBeNull();
      expect(listsSent(server)).toBe(tries);
      expect(storedDeviceProfile()?.upload).toMatchObject({ stage: 'sending' });
    });

    it('goes on from where it stopped once told to try again', async () => {
      const server = await arrive(
        'new',
        answering().holds(CreateShoppingListDocument),
      );
      const save = storage.set.bind(storage);
      const saving = jest
        .spyOn(storage, 'set')
        .mockImplementation((key, value) => {
          if (key === DEVICE_PROFILE_KEY) throw new Error('disk full');
          save(key, value);
        });
      await server.release(CreateShoppingListDocument);

      expect(await screen.findByText(t('deviceUpload.stopped'))).toBeVisible();
      expect(signOutButton()).toBeVisible();

      saving.mockRestore();
      await userEvent.press(screen.getByText(t('labels.tryAgain')));

      expect(
        await screen.findByText(t('deviceUpload.doneTitle')),
      ).toBeVisible();
      const [first, again] = server.keysFor(CreateShoppingListDocument);
      expect(again).toBe(first);
    });

    it('names what the account didn’t take, and keeps it until closed', async () => {
      const refused = {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        disposition: 'FAIL',
      } as const;
      const server = answering()
        .answers(CreateShoppingListDocument, { createShoppingList: refused })
        .answers(AddDietaryRestrictionDocument, { addRestriction: refused })
        .answers(UpdateUserProfileDocument, { updateProfile: refused });
      await arrive('new', server, [
        anAccount({
          id: 'device-1',
          profile: { firstName: 'Ada' },
          restrictions: [{ id: 'r-dairy', intolerance: 'DAIRY' }],
        }),
      ]);

      expect(
        await screen.findByText(t('deviceUpload.notAddedTitle')),
      ).toBeVisible();
      for (const [kind, name] of [
        ['shopping_list', 'Weekend'],
        ['shopping_list_item', 'Milk'],
        ['dietary_restriction', t('recipes.intolerance.DAIRY')],
      ] as const) {
        expect(screen.getByText(t(`deviceUpload.kinds.${kind}`))).toBeVisible();
        expect(screen.getByText(name)).toBeVisible();
      }
      expect(screen.getByText(t('deviceUpload.kinds.account'))).toBeVisible();
      expect(
        screen.getAllByText(t('deviceUpload.detailsNotAdded')),
      ).toHaveLength(1);
      expect(storedDeviceProfile()).not.toBeNull();

      await userEvent.press(screen.getByText(t('labels.done')));

      expect(storedDeviceProfile()).toBeNull();
      expect(useStore.getState().deviceUpload).toBeNull();
    });
  });
});
