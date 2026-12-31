import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainQueue } from '#/test-utils/builders/deviceClient';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { noHomes } from '#/test-utils/builders/home';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  aRefusedWrite,
  type RefusedChange,
} from '#/test-utils/builders/waitingWrites';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { UpdateFoodDislikeDocument } from '#features/profile/hooks/useFoodDislikes.generated';
import { DietaryProfileScreen } from '../DietaryProfileScreen';
import { UpdateBrandListDocument } from '#features/profile/hooks/useBrandLists.generated';
import ChangesNotSavedScreen from '../ChangesNotSavedScreen';

const t = translateIn('profile');

/** The list of changes not saved, once the server refused one to `Boycott`. */
async function openRefused(refusal: Omit<RefusedChange, 'listId'>) {
  const server = new EdgeServer();
  seedDevice(
    anAccount({
      id: 'user-1',
      brandLists: [{ id: 'l-boycott', name: 'Boycott', brands: [] }],
    }),
  );
  await aRefusedWrite(server, { listId: 'l-boycott', ...refusal });
  renderOnDevice(<ChangesNotSavedScreen />, { link: server.link });
  return server;
}

const retry = () => screen.queryByText(t('labels.retry'));
const discard = () => screen.queryByText(t('labels.discard'));

describe('ChangesNotSavedScreen', () => {
  it('names a change by the list it was to, says why it was not saved and what waits for it', async () => {
    await openRefused({ code: 'VERSION_CONFLICT', waiting: 2 });

    expect(screen.getByText('Boycott')).toBeTruthy();
    expect(screen.getByText(t('changesNotSaved.reasonConflict'))).toBeTruthy();
    expect(
      screen.getByText(t('changesNotSaved.waiting', { count: 2 })),
    ).toBeTruthy();
    expect(retry()).toBeTruthy();
  });

  it.each([
    [
      'the person may no longer make',
      { code: 'FORBIDDEN' },
      'changesNotSaved.reasonForbidden',
    ],
    [
      'to a list someone deleted',
      { code: 'NOT_FOUND' },
      'changesNotSaved.reasonGone',
    ],
    [
      'past the sync window',
      { code: 'VALIDATION_FAILED', madeDaysAgo: 91 },
      'changesNotSaved.reasonExpired',
    ],
  ] as const)(
    'leaves only discard for a change %s',
    async (_, refusal, reason) => {
      await openRefused(refusal);

      expect(screen.getByText(t(reason))).toBeTruthy();
      expect(retry()).toBeNull();
      expect(discard()).toBeTruthy();
    },
  );

  it('lists a food moved with no connection once, by its name', async () => {
    const server = new EdgeServer().fails(
      UpdateFoodDislikeDocument,
      aRefusal('VALIDATION_FAILED'),
    );
    useStore.setState({ isOnline: false });
    const view = renderOnDevice(<DietaryProfileScreen />, {
      seed: [
        noHomes,
        anAccount({
          id: 'user-1',
          restrictions: [
            { id: 'r-mushrooms', item: { id: 'mushrooms', name: 'Mushrooms' } },
          ],
        }),
      ],
      link: server.link,
      realLinks: true,
    });
    await act(async () => undefined);
    fireEvent.press(
      screen.getByRole('button', {
        name: t('a11y.removeNamed', { name: 'Mushrooms' }),
      }),
    );
    const [, , choices] = jest.mocked(alertService.alert).mock.lastCall ?? [];
    await act(async () => choices?.[0]?.onPress?.());
    view.unmount();

    useStore.setState({ isOnline: true });
    await act(drainQueue);
    renderOnDevice(<ChangesNotSavedScreen />, { link: server.link });

    expect(screen.getAllByText('Mushrooms')).toHaveLength(1);
    expect(
      screen.getByText(t('changesNotSaved.waiting', { count: 1 })),
    ).toBeTruthy();
    expect(screen.getAllByText(t('labels.discard'))).toHaveLength(1);
  });

  it('sends a retry to the server', async () => {
    const server = await openRefused({ code: 'VALIDATION_FAILED' });
    expect(screen.getByText(t('changesNotSaved.reasonRefused'))).toBeTruthy();
    const sent = server.requestsFor(UpdateBrandListDocument).length;

    fireEvent.press(retry()!);
    await server.answered(UpdateBrandListDocument, sent + 1);

    // Refused again, it is kept again.
    expect(screen.getByText('Boycott')).toBeTruthy();
    expect(server.requestsFor(UpdateBrandListDocument).at(-1)).toMatchObject({
      input: { id: 'l-boycott', isEnabled: false },
    });
  });

  it('asks before discarding, as nothing brings a change back', async () => {
    await openRefused({ code: 'VERSION_CONFLICT' });

    fireEvent.press(discard()!);
    expect(screen.getByText('Boycott')).toBeTruthy();
    const [, , buttons] = jest.mocked(alertService.alert).mock.lastCall ?? [];
    act(() => {
      buttons?.find(({ style }) => style === 'destructive')?.onPress?.();
    });

    expect(screen.queryByText('Boycott')).toBeNull();
    expect(screen.getByText(t('changesNotSaved.emptyTitle'))).toBeTruthy();
  });
});
