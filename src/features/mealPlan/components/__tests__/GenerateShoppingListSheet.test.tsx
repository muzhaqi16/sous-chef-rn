'use no memo';
import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aShoppingList,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { GenerateShoppingListSheet } from '../GenerateShoppingListSheet';

const t = translateIn('mealPlan');
const tShoppingList = translateIn('shoppingList');

type SheetProps = React.ComponentProps<typeof GenerateShoppingListSheet>;

const ME = { id: 'user-1', name: 'Sam' };

/** The account's two lists, as the feed holds them. */
const TWO_LISTS = [
  aShoppingList({ id: 'sl-1', name: 'Weekly Groceries', owner: ME }),
  aShoppingList({ id: 'sl-2', name: 'Party Supplies', owner: ME }),
];

const sheet = (props: Partial<SheetProps> = {}) => (
  <GenerateShoppingListSheet {...defaultProps} {...props} />
);

const renderSheet = (props: Partial<SheetProps> = {}, seed = TWO_LISTS) =>
  renderOnDevice(sheet(props), { seed: [anAccount({ id: ME.id }), ...seed] });

const generateButton = () =>
  screen.getByRole('button', { name: t('generateShoppingList.generate') });

const defaultProps = {
  visible: true,
  onClose: jest.fn(),
  onGenerate: jest.fn(),
  loading: false,
  generatedListIds: [],
};

describe('GenerateShoppingListSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the generate action', () => {
    renderSheet();
    expect(generateButton()).toBeEnabled();
  });

  it('renders the check pantry toggle', () => {
    renderSheet();
    expect(screen.getByText('Check pantry availability')).toBeTruthy();
    expect(
      screen.getByText('Deduct items you already have in your pantry'),
    ).toBeTruthy();
  });

  it('asks for a new or an existing list, a new one chosen', () => {
    renderSheet();
    const destination = within(
      screen.getByLabelText(t('generateShoppingList.destination')),
    );
    expect(
      destination.getByRole('radio', {
        name: t('generateShoppingList.newList'),
      }),
    ).toBeChecked();
    expect(
      destination.getByRole('radio', {
        name: t('generateShoppingList.existingList'),
      }),
    ).not.toBeChecked();
  });

  it('names the sheet', () => {
    renderSheet();
    expect(
      screen.getByText(t('mealPlanMain.generateShoppingListLabel')),
    ).toBeTruthy();
  });

  it('holds the generate while one is in flight', () => {
    renderSheet({ loading: true });
    expect(generateButton()).toBeDisabled();
    expect(screen.getByText('Generating shopping list...')).toBeTruthy();
  });

  it('says a new list is shared with the home, and not one the person has', async () => {
    const user = userEvent.setup();
    renderSheet({ homeName: 'My Home' });
    expect(
      screen.getByText('The shopping list will be shared with My Home'),
    ).toBeOnTheScreen();

    await user.press(screen.getByText('Existing list'));
    expect(screen.queryByText(/shared with/)).toBeNull();
  });

  it('does not show home sharing info when homeName is not provided', () => {
    renderSheet();
    expect(screen.queryByText(/shared with/)).toBeNull();
  });

  it('names the lists the plan made before, and says their items would repeat', () => {
    renderSheet({ generatedListIds: ['sl-1', 'sl-2'] });
    expect(
      screen.getByText(
        /already has lists: (?=.*Weekly Groceries)(?=.*Party Supplies).*repeats their items/,
      ),
    ).toBeVisible();
  });

  it('warns of no repeat for a plan that made no list', () => {
    renderSheet();
    expect(screen.queryByText(/already has/)).toBeNull();
  });

  it('shows custom name input in "new" mode', () => {
    renderSheet();
    expect(screen.getByText('List name (optional)')).toBeTruthy();
  });

  it('shows existing lists when switching to "existing" mode', async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.press(screen.getByText('Existing list'));
    expect(screen.getByText('Select a list')).toBeTruthy();
    expect(screen.getByText('Weekly Groceries')).toBeTruthy();
    expect(screen.getByText('Party Supplies')).toBeTruthy();
  });

  it('says the lists cannot be read offline, never that there are none', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    const user = userEvent.setup();
    renderOnDevice(sheet());
    await user.press(screen.getByText('Existing list'));
    expect(screen.queryByText(t('generateShoppingList.noLists'))).toBeNull();

    act(() => {
      useStore.setState({ apiReachable: true, isOnline: true });
      seedDevice(...TWO_LISTS);
    });
    expect(screen.getByText('Weekly Groceries')).toBeTruthy();
  });

  it('calls onGenerate when confirm button is pressed', async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.press(generateButton());
    expect(defaultProps.onGenerate).toHaveBeenCalledWith({
      checkPantry: true,
      name: undefined,
      shoppingListId: undefined,
    });
  });

  it('names the new list as typed, trimmed, without the pantry check', async () => {
    const user = userEvent.setup();
    renderSheet();
    fireEvent(
      screen.getByRole('switch', {
        name: t('generateShoppingList.checkPantry'),
      }),
      'valueChange',
      false,
    );
    const name = screen.getByPlaceholderText(
      t('generateShoppingList.listNamePlaceholder'),
    );
    fireEvent.changeText(name, 'n'.repeat(101));
    await user.press(generateButton());
    expect(
      screen.getByText(t('errors.textTooLong', { max: 100 })),
    ).toBeOnTheScreen();
    expect(defaultProps.onGenerate).not.toHaveBeenCalled();

    fireEvent.changeText(name, '  Party  ');
    await user.press(generateButton());
    expect(defaultProps.onGenerate).toHaveBeenCalledWith({
      checkPantry: false,
      name: 'Party',
      shoppingListId: undefined,
    });
  });

  it('generates into the list picked', async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.press(screen.getByText('Existing list'));
    await user.press(screen.getByText('Party Supplies'));
    await user.press(generateButton());
    expect(defaultProps.onGenerate).toHaveBeenCalledWith({
      checkPantry: true,
      name: undefined,
      shoppingListId: 'sl-2',
    });
  });

  it('says why a list takes nothing from the person, who picks another', async () => {
    const user = userEvent.setup();
    renderSheet({}, [
      aShoppingList({
        id: 'sl-1',
        name: 'Weekly Groceries',
        owner: { id: 'user-2', name: 'Ana' },
        collaborators: [{ personId: ME.id }],
      }),
      aShoppingList({ id: 'sl-2', name: 'Party Supplies', owner: ME }),
    ]);
    await user.press(screen.getByText('Existing list'));
    const shared = screen.getByText(
      tShoppingList('shoppingListPicker.cantAddHere'),
    );

    await user.press(shared);
    await user.press(generateButton());
    expect(defaultProps.onGenerate).not.toHaveBeenCalled();

    await user.press(screen.getByText('Party Supplies'));
    await user.press(generateButton());
    expect(defaultProps.onGenerate).toHaveBeenCalledWith(
      expect.objectContaining({ shoppingListId: 'sl-2' }),
    );
  });

  /** Ana's list, which the person is `given` to shop from. */
  const ofAna = (given: Partial<ShoppingListSeed>) =>
    aShoppingList({
      id: 'sl-3',
      name: 'Camping',
      owner: { id: 'user-2', name: 'Ana' },
      collaborators: [{ personId: ME.id, canAddItems: true }],
      ...given,
    });

  it.each([
    [
      'its owner stopped the person adding to',
      ofAna({ collaborators: [{ personId: ME.id }] }),
      tShoppingList('shoppingListPicker.noAddPermission', {
        listName: 'Camping',
      }),
    ],
    [
      'is no longer one of the lists',
      ofAna({ status: ListStatus.Archived }),
      t('generateShoppingList.listGone'),
    ],
  ])(
    'generates nothing into a list picked that %s, and says why',
    async (_label, since, why) => {
      const user = userEvent.setup();
      renderSheet({}, [...TWO_LISTS, ofAna({})]);
      await user.press(screen.getByText('Existing list'));
      await user.press(screen.getByText('Camping'));

      act(() => seedDevice(since));
      expect(
        screen.queryByRole('radio', { checked: true, name: /Camping/ }),
      ).toBeNull();
      await user.press(generateButton());

      expect(screen.getByText(why)).toBeVisible();
      expect(defaultProps.onGenerate).not.toHaveBeenCalled();

      await user.press(screen.getByText('Party Supplies'));
      expect(screen.queryByText(why)).toBeNull();
      await user.press(generateButton());
      expect(defaultProps.onGenerate).toHaveBeenCalledWith(
        expect.objectContaining({ shoppingListId: 'sl-2' }),
      );
    },
  );

  it('asks for a list on the field when generating into one with none picked', async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.press(screen.getByText('Existing list'));
    const pickAList = t('generateShoppingList.selectListLabel');
    expect(screen.getAllByText(pickAList)).toHaveLength(1);

    await user.press(generateButton());

    // The field's label, and now its message.
    expect(screen.getAllByText(pickAList)).toHaveLength(2);
    expect(defaultProps.onGenerate).not.toHaveBeenCalled();
    expect(generateButton()).toBeEnabled();

    await user.press(screen.getByText('Weekly Groceries'));
    expect(screen.getAllByText(pickAList)).toHaveLength(1);
  });

  it('opens fresh: the destination and name go with the closing', async () => {
    const user = userEvent.setup();
    const view = renderSheet();
    fireEvent.changeText(
      screen.getByPlaceholderText(
        t('generateShoppingList.listNamePlaceholder'),
      ),
      'Party',
    );
    await user.press(screen.getByText('Existing list'));

    view.rerender(sheet({ visible: false }));
    view.rerender(sheet());

    expect(
      screen.getByPlaceholderText(
        t('generateShoppingList.listNamePlaceholder'),
      ),
    ).toHaveDisplayValue('');
    expect(screen.queryByText('Select a list')).toBeNull();
  });
});
