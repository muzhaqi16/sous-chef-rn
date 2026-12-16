import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount, type BrandListSeed } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { t } from '#i18n';
import { useStore } from '#store';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { profileTestIDs } from '#features/profile/testIDs';
import {
  CreateBrandListDocument,
  UpdateBrandListDocument,
} from '#features/profile/hooks/useBrandLists.generated';
import { BrandListsScreen } from '../BrandListsScreen';
import { drainTimers } from '#/test-utils/drainTimers';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#components/templates/SubScreen', () => {
  const { View, Pressable, Text } = require('react-native');
  return {
    SubScreen: ({
      children,
      actions = [],
    }: {
      children?: React.ReactNode;
      actions?: { accessibilityLabel: string; onPress: () => void }[];
    }) => (
      <View>
        {actions.map(action => (
          <Pressable
            key={action.accessibilityLabel}
            accessibilityLabel={action.accessibilityLabel}
            onPress={action.onPress}
          >
            <Text>{action.accessibilityLabel}</Text>
          </Pressable>
        ))}
        {children}
      </View>
    ),
  };
});
// The sheet's own form is the kit's; here, what the screen does with a name.
jest.mock(
  '#components/organisms/TextEditBottomSheet/TextEditBottomSheet',
  () => {
    const { Pressable, Text } = require('react-native');
    return {
      TextEditBottomSheet: ({
        visible,
        onSave,
      }: {
        visible: boolean;
        onSave: (value: string) => void;
      }) =>
        visible ? (
          <Pressable testID="name-sheet" onPress={() => onSave(' Snacks ')}>
            <Text>name sheet</Text>
          </Pressable>
        ) : null,
    };
  },
);

jest.mock('#utils/generateEntityId', () => ({
  generateEntityId: jest.fn(() => 'l-new'),
}));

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
    seed: lists ? [anAccount({ id: 'user-1', brandLists: lists })] : [],
    link: server.link,
  });
  return server;
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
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
    expect(jest.mocked(useAppNavigation)().toBrandList).toHaveBeenCalledWith({
      listId: 'l-boycott',
    });
  });

  it('makes a list from the name typed and opens it', async () => {
    const server = openLists(
      [],
      new EdgeServer().answers(CreateBrandListDocument, {
        createBrandList: {
          __typename: 'CreateBrandListPayload',
          brandList: {
            id: 'l-new',
            name: 'Snacks',
            isEnabled: true,
            version: 1,
          },
        },
      }),
    );

    expect(screen.getByText(t('brandLists.emptyTitle'))).toBeTruthy();
    // The header's action and the empty state's both make one.
    const [headerAction] = screen.getAllByLabelText(t('brandLists.newList'));
    fireEvent.press(headerAction!);
    fireEvent.press(screen.getByTestId('name-sheet'));

    await drainTimers();
    expect(server.requestsFor(CreateBrandListDocument)).toEqual([
      { input: { id: 'l-new', name: 'Snacks', isEnabled: true } },
    ]);
    expect(jest.mocked(useAppNavigation)().toBrandList).toHaveBeenCalledWith({
      listId: 'l-new',
    });
  });
});
