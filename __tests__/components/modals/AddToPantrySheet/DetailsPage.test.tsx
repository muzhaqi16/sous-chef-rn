import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { DetailsPage } from '#features/pantry/components/modals/AddToPantrySheet/DetailsPage';
import { pantryTestIDs } from '#features/pantry/testIDs';

describe('DetailsPage', () => {
  const props = {
    quantityInput: '1',
    setQuantityInput: jest.fn(),
    unit: '',
    unitInfo: null,
    isSized: false,
    setUnit: jest.fn(),
    handleUnitSelected: jest.fn(),
    holdsContents: true,
    sizeInput: '',
    setSizeInput: jest.fn(),
    sizeUnit: '',
    setSizeUnit: jest.fn(),
    handleSizeUnitSelected: jest.fn(),
    insets: { bottom: 0 },
  };

  it('asks how many, and what each one holds', () => {
    renderOnDevice(<DetailsPage {...props} />);

    expect(
      screen.getByTestId(pantryTestIDs.addDetailsQuantityInput),
    ).toHaveDisplayValue('1');
    expect(screen.getByText('Each holds')).toBeOnTheScreen();
  });

  it('asks nothing of the kind for a measure', () => {
    renderOnDevice(<DetailsPage {...props} holdsContents={false} />);

    expect(screen.queryByText('Each holds')).toBeNull();
  });
});
