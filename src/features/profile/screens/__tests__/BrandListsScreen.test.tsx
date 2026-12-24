import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { anAccount, type BrandListSeed } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { profileTestIDs } from '#features/profile/testIDs';
import {
  CreateBrandListDocument,
  UpdateBrandListDocument,
} from '#features/profile/hooks/useBrandLists.generated';
import { BrandListsScreen } from '../BrandListsScreen';

const t = translateIn('profile');

const BOYCOTT: BrandListSeed = {
  id: 'l-boycott',
  name: 'Boycott',
  brands: [
    { entryId: 'e-1', brandId: 'b-1', name: 'SodaCo' },
    { entryId: 'e-2', brandId: 'b-2', name: 'ChipCo' },
  ],
};

/** The screen over the person's `lists`; none held at all with `null`. */
const openLists = (
  lists: readonly BrandListSeed[] | null,
  server = new EdgeServer(),
) => {
  renderOnDevice(<BrandListsScreen />, {
    screens: { BrandList: standIn },
    seed: lists ? [anAccount({ id: 'user-1', brandLists: lists })] : [],
    link: server.link,
  });
  return server;
};

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('BrandListsScreen', () => {
  it('says lists never loaded are not available offline, not that there are none', () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    openLists(null);

    expect(screen.getByText('Not available offline')).toBeTruthy();
    expect(screen.queryByText(t('brandLists.emptyTitle'))).toBeNull();
  });

  it('shows each list with its brand count and its own switch', async () => {
    const server = openLists(
      [BOYCOTT],
      new EdgeServer().holds(UpdateBrandListDocument),
    );

    expect(screen.getByText('Boycott')).toBeTruthy();
    expect(
      screen.getByText(t('brandLists.brandCount', { count: 2 })),
    ).toBeTruthy();
    fireEvent(
      screen.getByTestId(profileTestIDs.brandListSwitch('l-boycott')),
      'valueChange',
      false,
    );
    await server.receives(UpdateBrandListDocument);
    expect(server.requestsFor(UpdateBrandListDocument)).toMatchObject([
      { input: { id: 'l-boycott', isEnabled: false, version: 1 } },
    ]);

    fireEvent.press(screen.getByText('Boycott'));
    expect(
      screen.getByText(standInText('BrandList', { listId: 'l-boycott' })),
    ).toBeVisible();
  });

  it('makes a list from the name typed and opens it', async () => {
    const server = openLists(
      [],
      new EdgeServer().answersFrom(CreateBrandListDocument, ({ input }) => ({
        createBrandList: {
          __typename: 'CreateBrandListPayload',
          brandList: {
            id: input.id,
            name: 'Snacks',
            isEnabled: true,
            version: 1,
          },
        },
      })),
    );
    const user = userEvent.setup();

    expect(screen.getByText(t('brandLists.emptyTitle'))).toBeTruthy();
    // The header's action and the empty state's both make one.
    const [headerAction] = screen.getAllByRole('button', {
      name: t('brandLists.newList'),
    });
    await user.press(headerAction!);
    await user.type(
      screen.getByPlaceholderText(t('brandLists.namePlaceholder')),
      ' Snacks ',
    );
    await user.press(screen.getByRole('button', { name: t('labels.save') }));

    await server.answered(CreateBrandListDocument);
    const [made] = server.requestsFor(CreateBrandListDocument);
    expect(made).toEqual({
      input: { id: expect.any(String), name: 'Snacks', isEnabled: true },
    });
    const listId = isRecord(made?.input) ? String(made.input.id) : '';
    expect(
      screen.getByText(standInText('BrandList', { listId })),
    ).toBeVisible();
  });
});
