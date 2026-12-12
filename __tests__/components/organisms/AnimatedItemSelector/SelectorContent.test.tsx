'use no memo';

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SelectorContent } from '../../../../src/components/organisms/AnimatedItemSelector/SelectorContent';
import type { SelectorConfig } from '../../../../src/components/organisms/AnimatedItemSelector/types';

jest.mock(
  '../../../../src/components/organisms/AnimatedItemSelector/ActionButtons',
  () => ({
    ActionButtons: () => null,
  }),
);

describe('SelectorContent', () => {
  type Item = { id: string; name: string };
  const baseConfig: SelectorConfig<Item> = {
    title: 'Select Item',
    data: [],
    onSelect: jest.fn(),
    displayProperty: 'name',
    actions: [],
  };

  it('renders loading state', () => {
    render(<SelectorContent config={{ ...baseConfig, loading: true }} />);
    expect(screen.getByText('Loading...')).toBeTruthy();
  });

  it('renders empty state with default message', () => {
    render(<SelectorContent config={baseConfig} />);
    expect(screen.getByText('No items yet')).toBeTruthy();
  });

  it('renders empty state with custom message', () => {
    render(
      <SelectorContent
        config={{ ...baseConfig, emptyMessage: 'Nothing here' }}
      />,
    );
    expect(screen.getByText('Nothing here')).toBeTruthy();
  });

  it('lists each item by its display property, the chosen one selected', () => {
    const data = [
      { id: '1', name: 'Item 1' },
      { id: '2', name: 'Item 2' },
    ];
    render(
      <SelectorContent config={{ ...baseConfig, data, selectedId: '2' }} />,
    );
    expect(
      screen.getByRole('button', { name: 'Item 1', selected: false }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Item 2', selected: true }),
    ).toBeOnTheScreen();
    expect(screen.queryByText('No items yet')).toBeNull();
  });
});
