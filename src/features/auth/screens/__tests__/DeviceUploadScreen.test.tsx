jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import React from 'react';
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
import { AddDietaryRestrictionDocument } from '#operations/user/user.generated';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { storedDeviceProfile } from '#store/deviceProfile';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { DeviceUploadScreen } from '../DeviceUploadScreen';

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

beforeEach(() => {
  jest.clearAllMocks();
  memoryKeychain.reset();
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

      expect(screen.getByText(t('deviceUpload.sendingTitle'))).toBeVisible();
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
          .holds(CreateShoppingListDocument, { times: 1 }),
      );
      server.health('down');
      act(() => {
        useStore.setState({ isOnline: false, apiReachable: null });
      });
      await server.release(CreateShoppingListDocument);

      expect(await screen.findByText(t('deviceUpload.waiting'))).toBeVisible();

      server.health('up');
      act(() => {
        useStore.setState({ isOnline: true, apiReachable: true });
      });

      expect(
        await screen.findByText(t('deviceUpload.doneTitle')),
      ).toBeVisible();
      expect(listsSent(server)).toBe(2);
    });

    it('names what the account didn’t take, and keeps it until closed', async () => {
      const refused = {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        disposition: 'FAIL',
      } as const;
      const server = answering()
        .answers(CreateShoppingListDocument, { createShoppingList: refused })
        .answers(AddDietaryRestrictionDocument, { addRestriction: refused });
      await arrive('new', server, [
        anAccount({
          id: 'device-1',
          restrictions: [{ id: 'r-dairy', intolerance: 'DAIRY' }],
        }),
      ]);

      expect(
        await screen.findByText(t('deviceUpload.notAddedTitle')),
      ).toBeVisible();
      expect(screen.getByText('Weekend')).toBeVisible();
      expect(screen.getByText('Milk')).toBeVisible();
      expect(screen.getByText(t('recipes.intolerance.DAIRY'))).toBeVisible();
      expect(storedDeviceProfile()).not.toBeNull();

      await userEvent.press(screen.getByText(t('labels.done')));

      expect(storedDeviceProfile()).toBeNull();
      expect(useStore.getState().deviceUpload).toBeNull();
    });
  });
});
