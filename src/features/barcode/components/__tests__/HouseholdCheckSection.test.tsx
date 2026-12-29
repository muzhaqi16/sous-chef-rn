import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { HouseholdCheckSection } from '../HouseholdCheckSection';

const t = translateIn('barcode');

const retry = jest.fn();

describe("a product's check for the household", () => {
  it('says only to check the label, never that the product is safe', () => {
    render(
      <HouseholdCheckSection
        check="checked"
        caveat
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.getByText(t('dietaryAlerts.checkLabel'))).toBeVisible();
    expect(screen.queryByText(t('dietaryAlerts.stale'))).toBeNull();
    expect(screen.queryByText(/safe|-free|no allergens/i)).toBeNull();
  });

  it('says nothing where no restriction can alert', () => {
    render(
      <HouseholdCheckSection
        check="checked"
        caveat={false}
        restrictionsApply={false}
        onRetry={retry}
      />,
    );

    expect(screen.queryByTestId(barcodeTestIDs.householdCaveat)).toBeNull();
    expect(screen.queryByTestId(barcodeTestIDs.householdUnchecked)).toBeNull();
  });

  it('marks an answer from earlier as possibly out of date', () => {
    render(
      <HouseholdCheckSection
        check="stale"
        caveat
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.getByText(t('dietaryAlerts.stale'))).toBeVisible();
    expect(screen.getByText(t('dietaryAlerts.checkLabel'))).toBeVisible();
  });

  it('says a never-checked product needs a connection', () => {
    render(
      <HouseholdCheckSection
        check="unchecked"
        caveat={false}
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.getByText(t('dietaryAlerts.needsConnection'))).toBeVisible();
  });

  it('says the check failed, not that it needs a connection, when online', () => {
    render(
      <HouseholdCheckSection
        check="failed"
        caveat={false}
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.getByText(t('dietaryAlerts.checkFailed'))).toBeVisible();
    expect(screen.queryByText(t('dietaryAlerts.needsConnection'))).toBeNull();

    fireEvent.press(screen.getByText(t('labels.tryAgain')));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('says without an account that the check needs one', () => {
    renderOnDevice(
      <HouseholdCheckSection
        check="unchecked"
        caveat={false}
        restrictionsApply
        onRetry={retry}
      />,
      { seed: [aDeviceProfile()] },
    );

    expect(screen.getByText(t('dietaryAlerts.needsAccount'))).toBeVisible();
  });
});
