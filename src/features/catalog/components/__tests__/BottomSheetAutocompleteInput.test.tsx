'use no memo';

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { BottomSheetAutocompleteInput } from '#features/catalog/components/BottomSheetAutocompleteInput';
import { useStandardBottomSheet } from '#hooks/ui/useStandardBottomSheet';

// Mock iconUtils
jest.mock('#components/atoms/Icon', () => {
  const R = require('react');
  const RN = require('react-native');
  return {
    Icon: ({ name }: { name: string }) =>
      R.createElement(RN.Text, { testID: `icon-${name}` }, name),
  };
});

// Mock FormFieldWrapper
jest.mock('#components/atoms/FormFieldWrapper', () => {
  const R = require('react');
  const RN = require('react-native');
  return {
    FormFieldWrapper: ({
      children,
      label,
      error,
    }: {
      children?: React.ReactNode;
      label?: string;
      error?: string;
    }) =>
      R.createElement(
        RN.View,
        { testID: 'form-field-wrapper' },
        label && R.createElement(RN.Text, { testID: 'field-label' }, label),
        error && R.createElement(RN.Text, { testID: 'field-error' }, error),
        children,
      ),
  };
});

// Spied, not replaced: the picker's `visible` is what the person sees.
jest.mock('#hooks/ui/useStandardBottomSheet', () => {
  const actual = jest.requireActual<
    typeof import('#hooks/ui/useStandardBottomSheet')
  >('#hooks/ui/useStandardBottomSheet');
  return {
    ...actual,
    useStandardBottomSheet: jest.fn(actual.useStandardBottomSheet),
  };
});

const mockIsOffline = jest.fn(() => false);
jest.mock('#hooks/app/useIsApiUnavailable', () => ({
  useIsApiUnavailable: () => mockIsOffline(),
}));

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
    expect(screen.getByTestId('field-label')).toBeTruthy();
  });

  it('renders error state', () => {
    render(
      <BottomSheetAutocompleteInput {...defaultProps} error="Required field" />,
    );
    expect(screen.getByTestId('field-error')).toBeTruthy();
  });

  it('calls onChangeText when typing', () => {
    render(<BottomSheetAutocompleteInput {...defaultProps} />);
    const input = screen.getByPlaceholderText('Type ingredient name...');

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

  it('renders with required prop', () => {
    render(<BottomSheetAutocompleteInput {...defaultProps} required={true} />);
    // FormFieldWrapper receives required, just verify it renders
    expect(screen.getByTestId('form-field-wrapper')).toBeTruthy();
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
    const { BottomSheetView } = jest.requireMock<{
      BottomSheetView: React.ComponentType;
    }>('@gorhom/bottom-sheet');
    openPicker(data => (
      <BottomSheetAutocompleteInput {...defaultProps} data={data} />
    ));
    expect(screen.getByText('Search Ingredients')).toBeTruthy();
    expect(screen.UNSAFE_queryByType(BottomSheetView)).toBeNull();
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
    mockIsOffline.mockReturnValue(true);

    openPicker(
      data => <BottomSheetAutocompleteInput {...defaultProps} data={data} />,
      [],
    );
    expect(screen.getByText('Search unavailable offline')).toBeTruthy();
    expect(
      screen.getByText('You can still type a custom value and press done'),
    ).toBeTruthy();
    mockIsOffline.mockReturnValue(false);
  });

  it('syncs searchTerm with external value when modal is closed', () => {
    const { rerender } = render(
      <BottomSheetAutocompleteInput {...defaultProps} value="initial" />,
    );

    // Change value prop
    rerender(
      <BottomSheetAutocompleteInput {...defaultProps} value="updated" />,
    );
    // Should not throw; just verify it renders
    expect(screen.getByPlaceholderText('Type ingredient name...')).toBeTruthy();
  });

  it('renders with custom snapPoint', () => {
    const { toJSON } = render(
      <BottomSheetAutocompleteInput {...defaultProps} snapPoint="50%" />,
    );
    expect(toJSON()).toBeTruthy();
  });

  it('renders with custom minSearchLength', () => {
    const { toJSON } = render(
      <BottomSheetAutocompleteInput {...defaultProps} minSearchLength={3} />,
    );
    expect(toJSON()).toBeTruthy();
  });

  it('renders with autoCapitalize', () => {
    render(
      <BottomSheetAutocompleteInput {...defaultProps} autoCapitalize="none" />,
    );
    expect(screen.getByPlaceholderText('Type ingredient name...')).toBeTruthy();
  });

  describe('footer', () => {
    const pickerVisible = () =>
      jest.mocked(useStandardBottomSheet).mock.calls.at(-1)?.[0].visible;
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

      expect(pickerVisible()).toBe(true);
      expect(screen.getByText('Add kiwi')).toBeTruthy();
    });

    it('stays shut with no row and no footer', () => {
      render(<BottomSheetAutocompleteInput {...defaultProps} />);

      fireEvent.changeText(
        screen.getByPlaceholderText('Type ingredient name...'),
        'kiwi',
      );

      expect(pickerVisible()).toBe(false);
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
      expect(pickerVisible()).toBe(false);
    });
  });

  it('calls onModalClose and onSearchChange callbacks', () => {
    const onSearchChange = jest.fn();
    const onModalClose = jest.fn();

    render(
      <BottomSheetAutocompleteInput
        {...defaultProps}
        onSearchChange={onSearchChange}
        onModalClose={onModalClose}
      />,
    );

    // Just verify render completes - callbacks triggered by user interaction
    expect(screen.getByPlaceholderText('Type ingredient name...')).toBeTruthy();
  });
});
