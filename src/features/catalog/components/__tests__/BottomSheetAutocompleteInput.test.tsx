'use no memo';

import { useStore } from '#store';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BottomSheetAutocompleteInput } from '#features/catalog/components/BottomSheetAutocompleteInput';

const t = translateIn('catalog');

interface TestItem {
  id: string;
  name: string;
}

const testItems: TestItem[] = [
  { id: '1', name: 'Apple' },
  { id: '2', name: 'Banana' },
  { id: '3', name: 'Cherry' },
];

describe('BottomSheetAutocompleteInput', () => {
  const defaultProps = {
    label: 'Ingredient',
    value: '',
    onChangeText: jest.fn(),
    placeholder: 'Type ingredient name...',
    title: 'Search Ingredients',
    searchPlaceholder: 'Search...',
    data: [] as TestItem[],
    renderItem: (item: TestItem) => (
      <React.Fragment key={item.id}>
        {React.createElement('Text', { testID: `item-${item.id}` }, item.name)}
      </React.Fragment>
    ),
    keyExtractor: (item: TestItem) => item.id,
    onSelectItem: jest.fn(),
    emptyText: 'No results found',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  /**
   * Opens the picker as a person does, on rows matching what they type, then
   * shows it with `answered`: what the search inside it found next.
   */
  const openPicker = (
    picker: (data: TestItem[]) => React.ReactElement,
    answered: TestItem[] = testItems,
  ) => {
    const view = render(picker(testItems));
    fireEvent.changeText(
      screen.getByPlaceholderText('Type ingredient name...'),
      'ap',
    );
    view.rerender(picker(answered));
  };

  it('renders the text input', () => {
    render(<BottomSheetAutocompleteInput {...defaultProps} />);
    expect(screen.getByPlaceholderText('Type ingredient name...')).toBeTruthy();
  });

  it('renders with label', () => {
    render(<BottomSheetAutocompleteInput {...defaultProps} />);
    expect(screen.getByText('Ingredient')).toBeVisible();
  });

  it('renders error state', () => {
    render(
      <BottomSheetAutocompleteInput {...defaultProps} error="Required field" />,
    );
    expect(screen.getByText('Required field')).toBeVisible();
  });

  it('hands on what is typed at once, and as it was typed', () => {
    render(<BottomSheetAutocompleteInput {...defaultProps} />);
    const input = screen.getByPlaceholderText('Type ingredient name...');
    expect(input).toHaveProp('autoCorrect', false);

    fireEvent.changeText(input, 'app');
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('app');
  });

  it('renders with testID', () => {
    render(
      <BottomSheetAutocompleteInput
        {...defaultProps}
        testID="ingredient-input"
      />,
    );
    expect(screen.getByTestId('ingredient-input')).toBeTruthy();
  });

  it('marks a required field beside its label', () => {
    render(<BottomSheetAutocompleteInput {...defaultProps} required={true} />);
    expect(screen.getByText('Ingredient *')).toBeVisible();
  });

  it('renders the bottom sheet modal title', () => {
    openPicker(data => (
      <BottomSheetAutocompleteInput {...defaultProps} data={data} />
    ));
    expect(screen.getByText('Search Ingredients')).toBeTruthy();
  });

  it('keeps the list out of gorhom BottomSheetView', () => {
    // gorhom 5.2.14 styles `BottomSheetView` `position: 'absolute'` with no
    // `bottom`, so anything inside it is never height-bounded: a FlashList
    // wrapped in one grows to every row and cannot scroll. The picker must
    // wrap its list in a plain flex View.
    const gorhom = jest.requireMock<{
      BottomSheetView: React.FunctionComponent;
    }>('@gorhom/bottom-sheet');
    const bottomSheetView = jest.spyOn(gorhom, 'BottomSheetView');
    openPicker(data => (
      <BottomSheetAutocompleteInput {...defaultProps} data={data} />
    ));
    expect(screen.getByText('Search Ingredients')).toBeTruthy();
    expect(bottomSheetView).not.toHaveBeenCalled();
    bottomSheetView.mockRestore();
  });

  it('closes via the header close button without rewriting the field', () => {
    const onModalClose = jest.fn();
    const onChangeText = jest.fn();
    openPicker(data => (
      <BottomSheetAutocompleteInput
        {...defaultProps}
        data={data}
        onChangeText={onChangeText}
        onModalClose={onModalClose}
      />
    ));
    onChangeText.mockClear();

    fireEvent.press(screen.getByTestId('header-close-button'));

    expect(onModalClose).toHaveBeenCalledTimes(1);
    // Every keystroke in the picker already went through onChangeText, so
    // closing has nothing to commit.
    expect(onChangeText).not.toHaveBeenCalled();
  });

  it('renders empty state text when no data', () => {
    openPicker(
      data => <BottomSheetAutocompleteInput {...defaultProps} data={data} />,
      [],
    );
    expect(screen.getByText('No results found')).toBeTruthy();
  });

  it('renders empty state with subtext', () => {
    openPicker(
      data => (
        <BottomSheetAutocompleteInput
          {...defaultProps}
          data={data}
          emptySubtext="Try a different search term"
        />
      ),
      [],
    );
    expect(screen.getByText('Try a different search term')).toBeTruthy();
  });

  it('renders loading state', () => {
    openPicker(
      data => (
        <BottomSheetAutocompleteInput
          {...defaultProps}
          data={data}
          loading={data.length === 0}
        />
      ),
      [],
    );
    expect(screen.getByText('Loading...')).toBeTruthy();
  });

  it('renders custom loading component', () => {
    const CustomLoading = () => (
      <React.Fragment>
        {React.createElement(
          'Text',
          { testID: 'custom-loading' },
          'Custom loading...',
        )}
      </React.Fragment>
    );
    openPicker(
      data => (
        <BottomSheetAutocompleteInput
          {...defaultProps}
          data={data}
          loading={data.length === 0}
          renderLoadingComponent={CustomLoading}
        />
      ),
      [],
    );
    expect(screen.getByTestId('custom-loading')).toBeTruthy();
  });

  it('renders custom empty component', () => {
    const CustomEmpty = () => (
      <React.Fragment>
        {React.createElement(
          'Text',
          { testID: 'custom-empty' },
          'Custom empty',
        )}
      </React.Fragment>
    );
    openPicker(
      data => (
        <BottomSheetAutocompleteInput
          {...defaultProps}
          data={data}
          renderEmptyComponent={CustomEmpty}
        />
      ),
      [],
    );
    expect(screen.getByTestId('custom-empty')).toBeTruthy();
  });

  it('shows offline message when not online', () => {
    useStore.setState({ isOnline: false });

    openPicker(
      data => <BottomSheetAutocompleteInput {...defaultProps} data={data} />,
      [],
    );
    expect(screen.getByText('Search unavailable offline')).toBeTruthy();
    expect(
      screen.getByText('You can still type a custom value and press done'),
    ).toBeTruthy();
    useStore.setState({ isOnline: true });
  });

  it('says searching needs an account without one, offers it, and still takes a typed value', () => {
    seedDevice(aDeviceProfile());

    openPicker(
      data => <BottomSheetAutocompleteInput {...defaultProps} data={data} />,
      [],
    );

    expect(screen.getByText(t('autocomplete.needsAccountTitle'))).toBeTruthy();
    expect(screen.getByText(t('autocomplete.offlineSubtitle'))).toBeTruthy();
    fireEvent.press(screen.getByText(t('withoutAccount.create')));
    expect(alertService.alert).toHaveBeenCalledWith(
      t('withoutAccount.leaveTitle'),
      t('withoutAccount.leaveBody'),
      expect.any(Array),
    );
  });

  it('opens once what is typed reaches its minimum length', () => {
    render(
      <BottomSheetAutocompleteInput
        {...defaultProps}
        data={testItems}
        minSearchLength={3}
      />,
    );
    const input = screen.getByPlaceholderText('Type ingredient name...');

    fireEvent.changeText(input, 'ap');
    expect(screen.queryByText('Search Ingredients')).toBeNull();

    fireEvent.changeText(input, 'app');
    expect(screen.getByText('Search Ingredients')).toBeTruthy();
  });

  it('stays shut for rows that come once it is left with nothing typed', () => {
    const onEndEditing = jest.fn();
    const picker = (data: TestItem[]) => (
      <BottomSheetAutocompleteInput
        {...defaultProps}
        data={data}
        opensOnFocus
        onEndEditing={onEndEditing}
      />
    );
    const view = render(picker([]));
    const input = screen.getByPlaceholderText('Type ingredient name...');
    fireEvent(input, 'focus');

    fireEvent(input, 'endEditing');
    view.rerender(picker(testItems));
    expect(onEndEditing).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Search Ingredients')).toBeNull();

    fireEvent(input, 'focus');
    expect(screen.getByText('Search Ingredients')).toBeTruthy();
  });

  it('opens on the matches of a typed term that come once its field is left', () => {
    const picker = (data: TestItem[]) => (
      <BottomSheetAutocompleteInput {...defaultProps} data={data} />
    );
    const view = render(picker([]));
    const input = screen.getByPlaceholderText('Type ingredient name...');
    fireEvent.changeText(input, 'ap');

    fireEvent(input, 'endEditing');
    view.rerender(picker(testItems));
    expect(screen.getByText('Search Ingredients')).toBeTruthy();
  });

  describe('footer', () => {
    const footer = (onPress = jest.fn()) => ({
      content: React.createElement('Text', null, 'Add kiwi'),
      onPress,
    });

    it('opens on a footer alone when no row matches', () => {
      render(
        <BottomSheetAutocompleteInput {...defaultProps} footer={footer()} />,
      );

      fireEvent.changeText(
        screen.getByPlaceholderText('Type ingredient name...'),
        'kiwi',
      );

      expect(screen.getByText('Search Ingredients')).toBeTruthy();
      expect(screen.getByText('Add kiwi')).toBeTruthy();
    });

    it('stays shut with no row and no footer', () => {
      render(<BottomSheetAutocompleteInput {...defaultProps} />);

      fireEvent.changeText(
        screen.getByPlaceholderText('Type ingredient name...'),
        'kiwi',
      );

      expect(screen.queryByText('Search Ingredients')).toBeNull();
    });

    it('runs its action, then closes the picker as a pick does', () => {
      const onPress = jest.fn();
      const onModalClose = jest.fn();
      render(
        <BottomSheetAutocompleteInput
          {...defaultProps}
          footer={footer(onPress)}
          onModalClose={onModalClose}
        />,
      );
      fireEvent.changeText(
        screen.getByPlaceholderText('Type ingredient name...'),
        'kiwi',
      );

      fireEvent.press(screen.getByText('Add kiwi'));

      expect(onPress).toHaveBeenCalledTimes(1);
      expect(onModalClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Search Ingredients')).toBeNull();
    });
  });

  it("hands what is typed in the picker's search to its owner", () => {
    const onSearchChange = jest.fn();
    const onChangeText = jest.fn();
    openPicker(data => (
      <BottomSheetAutocompleteInput
        {...defaultProps}
        data={data}
        opensOnFocus
        onChangeText={onChangeText}
        onSearchChange={onSearchChange}
      />
    ));

    fireEvent.changeText(screen.getByPlaceholderText('Search...'), 'apple');

    expect(onSearchChange).toHaveBeenCalledWith('apple');
    expect(onChangeText).toHaveBeenLastCalledWith('apple');

    // Opened again it searches for nothing yet, and leaves the field's value.
    fireEvent.press(screen.getByTestId('header-close-button'));
    fireEvent(screen.getByPlaceholderText('Type ingredient name...'), 'focus');

    expect(onSearchChange).toHaveBeenLastCalledWith('');
    expect(onChangeText).toHaveBeenLastCalledWith('apple');
  });
});
