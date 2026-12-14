import React from 'react';
import { screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { StockSettingsPage } from '../StockSettingsPage';

const props: React.ComponentProps<typeof StockSettingsPage> = {
  minQuantity: '',
  setMinQuantity: jest.fn(),
  restockQuantity: '',
  setRestockQuantity: jest.fn(),
  storeName: '',
  setStoreName: jest.fn(),
  handleStoreSelected: jest.fn(),
  costPerUnit: '',
  setCostPerUnit: jest.fn(),
  acquisitionMethod: 'PURCHASED',
  setAcquisitionMethod: jest.fn(),
  insets: { bottom: 0 },
};

const showPage = (pricesOn: boolean) =>
  renderOnDevice(<StockSettingsPage {...props} />, {
    seed: [anAccount({ pricesOn })],
  });

describe('StockSettingsPage', () => {
  it('asks what the item cost per unit with budget & prices on', () => {
    showPage(true);

    expect(screen.getByText('Cost per unit')).toBeTruthy();
    expect(screen.getByText('Store')).toBeTruthy();
  });

  it('asks for no cost with budget & prices off, and keeps the rest of the purchase', () => {
    showPage(false);

    expect(screen.queryByText('Cost per unit')).toBeNull();
    expect(screen.getByText('Store')).toBeTruthy();
    expect(screen.getByText('How acquired')).toBeTruthy();
    expect(screen.getByText('Alert When Below')).toBeTruthy();
  });
});
