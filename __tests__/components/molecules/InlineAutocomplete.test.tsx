'use no memo';

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { Text } from '#components/atoms/Text';
import { InlineAutocomplete } from '#features/catalog/components/InlineAutocomplete';

jest.mock('../../../src/components/atoms/Label', () => ({
  Label: ({ children }: { children: React.ReactNode }) => {
    const { Text: RNText } = require('react-native');
    return <RNText>{children}</RNText>;
  },
}));

interface AutocompleteItem {
  id: string;
  name: string;
}

describe('InlineAutocomplete', () => {
  const defaultProps = {
    value: '',
    onChangeText: jest.fn(),
    items: [] as AutocompleteItem[],
    renderItem: (item: AutocompleteItem) => <Text>{item.name}</Text>,
    keyExtractor: (item: AutocompleteItem) => item.id,
    onSelect: jest.fn(),
  };

  it('renders without crashing', () => {
    render(<InlineAutocomplete {...defaultProps} />);
    expect(screen.toJSON()).toBeTruthy();
  });

  it('renders label when provided', () => {
    render(<InlineAutocomplete {...defaultProps} label="Search items" />);
    expect(screen.getByText('Search items')).toBeTruthy();
  });

  it('renders placeholder in input', () => {
    render(
      <InlineAutocomplete {...defaultProps} placeholder="Type to search..." />,
    );
    expect(screen.getByPlaceholderText('Type to search...')).toBeTruthy();
  });

  it('renders error message when provided', () => {
    render(<InlineAutocomplete {...defaultProps} error="Field is required" />);
    expect(screen.getByText('Field is required')).toBeTruthy();
  });

  it('is named by its visible label, with required and its error', () => {
    render(
      <InlineAutocomplete
        {...defaultProps}
        label="Brand"
        required
        error="Pick a brand"
        placeholder="e.g. Organic Valley"
        testID="brand"
      />,
    );
    const input = screen.getByTestId('brand');

    expect(input.props.accessibilityLabel).toBe(
      t('a11y.requiredField', { label: 'Brand' }),
    );
    expect(input.props.accessibilityHint).toBe(
      t('a11y.fieldError', { error: 'Pick a brand' }),
    );
  });

  it('renders with testID', () => {
    render(<InlineAutocomplete {...defaultProps} testID="autocomplete" />);
    expect(screen.getByTestId('autocomplete')).toBeTruthy();
  });
});
