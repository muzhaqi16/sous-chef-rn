import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  aRefusedWrite,
  type RefusedChange,
} from '#/test-utils/builders/waitingWrites';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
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
