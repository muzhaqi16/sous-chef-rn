import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { translateIn } from '#i18n';
import { addPantryItemDefaults } from '#features/pantry/utils/addPantryItemFormConfig';
import { StockSettingsPage } from '../StockSettingsPage';

const t = translateIn('pantry');

const Page = () => {
  const { control } = useForm({ defaultValues: addPantryItemDefaults('') });
  return (
    <StockSettingsPage
      control={control}
      onAlertLevelChange={jest.fn()}
      levelUnit={{ symbol: 'kg' }}
      storeName=""
      setStoreName={jest.fn()}
      handleStoreSelected={jest.fn()}
      acquisitionMethod="PURCHASED"
      setAcquisitionMethod={jest.fn()}
      insets={{ bottom: 0 }}
    />
  );
};

const showPage = (pricesOn: boolean) =>
  renderOnDevice(<Page />, {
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
    expect(screen.getByText('Alert when down to (kg)')).toBeTruthy();
  });

  it('promises a low-stock notification only with an account, which the server sends it to', () => {
    showPage(true);
    expect(screen.getByText(t('addToPantry.lowStockHint'))).toBeTruthy();

    act(() => seedDevice(aDeviceProfile({ id: 'user-1' })));

    expect(screen.queryByText(t('addToPantry.lowStockHint'))).toBeNull();
    expect(screen.getByText('Alert when down to (kg)')).toBeTruthy();
  });
});
