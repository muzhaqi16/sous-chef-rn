import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { ItemSuggestionsDocument } from '#operations/item/item.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { kitTestIDs } from '#components/testIDs';
import { Text } from '#components/atoms/Text';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { alertService } from '#services/alertService';
import { pantrySheetConfig } from '#features/pantry/components/modals/AddToPantrySheet/pantrySheetConfig';
import type {
  BaseSuggestionItem,
  SuggestionsHookResult,
} from '#features/catalog/types';
import type { AddItemSheetConfig } from '../types';
import { AddItemSheet, AddItemSheetContent } from '../AddItemSheet';

const t = translateIn('catalog');

const PREFIX = pantrySheetConfig.testIDPrefix;

const CONFIG: AddItemSheetConfig = {
  ...pantrySheetConfig,
  suggestionGroups: [
    {
      key: 'add_again',
      titleKey: 'addItemSheet.sections.addAgain',
      accessor: grouped => grouped.addAgain ?? [],
      priority: 2,
    },
    {
      key: 'low_stock',
      titleKey: 'addItemSheet.sections.lowStock',
      accessor: grouped => grouped.lowStock ?? [],
      priority: 1,
      dismissible: true,
    },
  ],
};

const item = (name: string): BaseSuggestionItem => ({
  id: `s-${name}`,
  itemId: `item-${name}`,
  name,
  category: 'Dairy',
});

const suggestionsOf = (
  over: Partial<SuggestionsHookResult> = {},
): SuggestionsHookResult => ({
  grouped: {},
  state: 'empty',
  refetch: jest.fn(),
  ...over,
});

/** A server whose item search finds `names`; the semantic search stays unanswered. */
const finding = (...names: string[]) => {
  const found: AnswerOf<typeof ItemSuggestionsDocument> = {
    itemSuggestions: names.map(name => ({
      __typename: 'ItemSuggestion',
      id: `found-${name}`,
      name,
      brands: [],
    })),
  };
  return new EdgeServer().answers(ItemSuggestionsDocument, found);
};

/** A details step holding input, as a form typed into does. */
const ChangedForm = () => {
  useSheetUnsavedInput(true);
  return <Text role="body">Details step</Text>;
};

const props = {
  onClose: jest.fn(),
  onQuickAddSearchSuggestion: jest.fn(),
  onQuickAddSuggestion: jest.fn(),
  onDismissSuggestion: jest.fn(),
  onAddManually: jest.fn(),
};

async function openSheet(
  over: Partial<React.ComponentProps<typeof AddItemSheetContent>> = {},
  server = new EdgeServer(),
) {
  renderOnDevice(
    <AddItemSheet visible contextId="pantry-1" onClose={props.onClose}>
      <AddItemSheetContent
        {...props}
        config={CONFIG}
        suggestions={suggestionsOf()}
        {...over}
      />
    </AddItemSheet>,
    { link: server.link },
  );
  // The suggestions paint once the sheet's opening has gone idle.
  await act(
    () =>
      new Promise<void>(resolve => {
        requestIdleCallback(() => resolve());
      }),
  );
}

/**
 * Types a search and waits for the answer it asked for. The request is awaited
 * outside `act`: the search bar's debounce fires on a timer, and a held `act`
 * scope keeps back the render that sends it.
 */
async function search(server: EdgeServer, text: string) {
  fireEvent.changeText(
    screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
    text,
  );
  await server.requested(ItemSuggestionsDocument);
  await server.answered(ItemSuggestionsDocument);
}

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('the add-item sheet', () => {
  it('lists each source by priority, skipping empty ones, a long one capped behind More', async () => {
    await openSheet({
      suggestions: suggestionsOf({
        state: 'ready',
        grouped: {
          lowStock: ['Milk', 'Eggs', 'Butter', 'Cream', 'Yogurt', 'Kefir'].map(
            item,
          ),
          addAgain: [item('Bread')],
          recentlyDeleted: [],
        },
      }),
    });

    const titles = [
      t('addItemSheet.sections.lowStock'),
      t('addItemSheet.sections.addAgain'),
    ];
    const order = screen
      .getAllByText(new RegExp(titles.join('|')))
      .map(node => node.props.children);
    expect(order).toEqual(titles);
    expect(screen.queryByText('Kefir')).not.toBeOnTheScreen();

    await userEvent
      .setup()
      .press(
        screen.getByLabelText(
          `${t('labels.more')} ${t('addItemSheet.sections.lowStock')}`,
        ),
      );
    expect(screen.getByText('Kefir')).toBeOnTheScreen();
  });

  it('shows no heading for a source with nothing in it', async () => {
    await openSheet({
      suggestions: suggestionsOf({
        state: 'ready',
        grouped: { lowStock: [item('Milk')], addAgain: [] },
      }),
    });

    expect(
      screen.queryByText(t('addItemSheet.sections.addAgain')),
    ).not.toBeOnTheScreen();
  });

  it('comes back from a source drilled into', async () => {
    await openSheet({
      suggestions: suggestionsOf({
        state: 'ready',
        grouped: {
          lowStock: ['Milk', 'Eggs', 'Butter', 'Cream', 'Yogurt', 'Kefir'].map(
            item,
          ),
          addAgain: [item('Bread')],
        },
      }),
    });
    const user = userEvent.setup();
    await user.press(
      screen.getByLabelText(
        `${t('labels.more')} ${t('addItemSheet.sections.lowStock')}`,
      ),
    );

    await user.press(screen.getByTestId(kitTestIDs.headerBackButton));

    expect(screen.getByText('Bread')).toBeTruthy();
  });

  it('adds a suggestion pressed, and offers dismiss only where a source may', async () => {
    await openSheet({
      suggestions: suggestionsOf({
        state: 'ready',
        grouped: { lowStock: [item('Milk')], addAgain: [item('Bread')] },
      }),
    });
    const [addBread] = screen.getAllByLabelText(
      t('labels.addNamed', { name: 'Bread' }),
    );
    if (!addBread) throw new Error('no add for Bread');

    await userEvent.setup().press(addBread);

    expect(props.onQuickAddSuggestion).toHaveBeenCalledWith(item('Bread'));
    expect(
      screen.getByLabelText(t('labels.dismissNamed', { name: 'Milk' })),
    ).toBeTruthy();
    expect(
      screen.queryByLabelText(t('labels.dismissNamed', { name: 'Bread' })),
    ).not.toBeOnTheScreen();
  });

  it('says a failed read failed, offering a retry, not that there are none', async () => {
    const suggestions = suggestionsOf({ state: 'error' });
    await openSheet({ suggestions });

    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));

    expect(suggestions.refetch).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(t(CONFIG.emptyStateMessageKey)),
    ).not.toBeOnTheScreen();
  });

  it('says an offline miss is offline', async () => {
    await openSheet({ suggestions: suggestionsOf({ state: 'offline' }) });

    expect(screen.getByTestId(kitTestIDs.stateOffline)).toBeTruthy();
  });

  it('closes from its bar, adding nothing', async () => {
    await openSheet();

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.close') }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onQuickAddSuggestion).not.toHaveBeenCalled();
    expect(props.onQuickAddSearchSuggestion).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<SuggestionsHookResult>]>([
    ['nothing to suggest', {}],
    ['suggestions', { state: 'ready', grouped: { lowStock: [item('Milk')] } }],
  ])('offers manual entry before a search, with %s', async (_, over) => {
    await openSheet({
      suggestions: suggestionsOf(over),
      renderDetails: ({ itemName }) => (
        <Text role="body">{`[${itemName}]`}</Text>
      ),
    });

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.addManually') }));

    expect(screen.getByText('[]')).toBeTruthy();
  });

  it('says when there is nothing to suggest', async () => {
    await openSheet();

    expect(screen.getByText(t(CONFIG.emptyStateMessageKey))).toBeTruthy();
  });
});

describe('without an account', () => {
  it('leaves out the suggestions the server makes', async () => {
    await openSheet({ suggestions: suggestionsOf({ state: 'offline' }) });
    expect(screen.getByText(t('errors.notAvailableOffline'))).toBeVisible();

    act(() => seedDevice(aDeviceProfile()));

    expect(screen.queryByText(t('errors.notAvailableOffline'))).toBeNull();
    expect(
      screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
    ).toBeVisible();
  });

  it('offers no report on a result, which is the person’s own', async () => {
    const server = finding('Milk');
    await openSheet({}, server);
    await search(server, 'milk');
    expect(screen.getByLabelText(t('reportItem.footer'))).toBeVisible();

    act(() => seedDevice(aDeviceProfile()));

    expect(
      screen.getByLabelText(t('a11y.quickAdd', { name: 'Milk' })),
    ).toBeVisible();
    expect(screen.queryByLabelText(t('reportItem.footer'))).toBeNull();
  });
});

describe('its search', () => {
  // Opened on one letter, the search runs at once, with no debounce to wait out.
  it('waits for two letters', async () => {
    const server = finding('Milk');
    await openSheet({ initialSearchQuery: 'm' }, server);

    await search(server, 'mi');

    expect(server.requestsFor(ItemSuggestionsDocument)).toEqual([
      { input: { query: 'mi', first: 10 } },
    ]);
    expect(
      screen.getByLabelText(t('a11y.quickAdd', { name: 'Milk' })),
    ).toBeTruthy();
  });

  // The query goes out a timer after the term lands; read as "nothing found"
  // in between, the overview unmounts and remounts, and every row exits.
  it('keeps the suggestions standing until the search answers', async () => {
    const server = finding('Milk').holds(ItemSuggestionsDocument);
    await openSheet(
      {
        suggestions: suggestionsOf({
          state: 'ready',
          grouped: { lowStock: [item('Eggs')] },
        }),
      },
      server,
    );
    const row = screen.getByText('Eggs');

    fireEvent.changeText(
      screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
      'mi',
    );
    await server.requested(ItemSuggestionsDocument);

    expect(screen.getByText('Eggs')).toBe(row);
  });

  it('adds a result picked, and clears for the next, typing not yet searched included', async () => {
    const server = finding('Milk');
    await openSheet({}, server);
    await search(server, 'milk');
    fireEvent.changeText(
      screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
      'milk and',
    );

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('a11y.quickAdd', { name: 'Milk' })));

    expect(props.onQuickAddSearchSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'found-Milk', name: 'Milk' }),
    );
    expect(
      screen.queryByLabelText(t('a11y.quickAdd', { name: 'Milk' })),
    ).not.toBeOnTheScreen();
    expect(
      screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
    ).toHaveDisplayValue('');
  });

  // The owner's own state reaches the sheet a render late, after a form the
  // step mounts has read its defaults: the step is handed the name itself.
  it('turns to the details holding what was typed from their first render', async () => {
    const server = finding('Oat drink');
    const namesSeen: string[] = [];
    await openSheet(
      {
        renderDetails: ({ itemName }) => {
          namesSeen.push(itemName);
          return <Text role="body">Details step</Text>;
        },
      },
      server,
    );
    await search(server, 'oat milk');

    // One offer, now with the name: `getByTestId` refuses a second.
    expect(
      screen.getByText(
        t('addItemSheet.addManuallyWithTerm', { term: 'oat milk' }),
      ),
    ).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(catalogTestIDs.addManuallyButton(PREFIX)));

    expect(props.onAddManually).toHaveBeenCalledWith('oat milk');
    expect(screen.getByText('Details step')).toBeTruthy();
    expect(namesSeen[0]).toBe('oat milk');
  });

  it.each<[string, React.ReactNode, boolean]>([
    [
      'at once with nothing typed',
      <Text role="body">Details step</Text>,
      false,
    ],
    ['once a changed form is let go', <ChangedForm />, true],
  ])(
    'comes back from the details to the search it left, %s',
    async (_, form, asks) => {
      const server = finding('Oat drink');
      let goBack: () => void = () => undefined;
      let leading: string | undefined;
      await openSheet(
        {
          renderDetails: step => {
            ({ goBack, leading } = step);
            return form;
          },
        },
        server,
      );
      await search(server, 'oat milk');
      await userEvent
        .setup()
        .press(screen.getByTestId(catalogTestIDs.addManuallyButton(PREFIX)));
      expect(leading).toBe('back');

      act(() => {
        goBack();
      });

      expect(jest.mocked(alertService.alert)).toHaveBeenCalledTimes(
        asks ? 1 : 0,
      );
      if (asks) {
        expect(screen.getByText('Details step')).toBeTruthy();
        const [, , buttons] =
          jest.mocked(alertService.alert).mock.calls[0] ?? [];
        act(() => {
          buttons
            ?.find(button => button.text === t('labels.discard'))
            ?.onPress?.();
        });
      }
      expect(
        screen.getByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
      ).toHaveDisplayValue('oat milk');
      expect(props.onClose).not.toHaveBeenCalled();
    },
  );

  it('turns to a report in place', async () => {
    const server = finding('Milk');
    await openSheet({}, server);
    await search(server, 'milk');

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('reportItem.footer')));

    expect(
      screen.queryByTestId(catalogTestIDs.addItemSheetSearchInput(PREFIX)),
    ).not.toBeOnTheScreen();
  });
});

describe('opened on its details', () => {
  it('readies the owner, and offers a close, having no search behind it', async () => {
    let goBack: () => void = () => undefined;
    let leading: string | undefined;
    await openSheet({
      startStep: 'details',
      renderDetails: step => {
        ({ goBack, leading } = step);
        return <Text role="body">Details step</Text>;
      },
    });

    expect(props.onAddManually).toHaveBeenCalledWith('');
    expect(leading).toBe('close');
    act(() => {
      goBack();
    });

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});
