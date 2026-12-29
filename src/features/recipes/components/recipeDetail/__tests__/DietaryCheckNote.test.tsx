import React, { type ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { DietaryCheckNote } from '../DietaryCheckNote';

const t = translateIn('recipes');

const retry = jest.fn();

/** The note over a settled check that found nothing, but for what `state` says. */
const note = (state: Partial<ComponentProps<typeof DietaryCheckNote>> = {}) => (
  <DietaryCheckNote
    check="checked"
    flagged={false}
    breaksDiet={false}
    restrictionsApply
    onRetry={retry}
    {...state}
  />
);

describe('DietaryCheckNote', () => {
  it('says a never-checked recipe needs a connection, never showing nothing', () => {
    render(note({ check: 'unchecked' }));

    expect(screen.getByTestId(recipesTestIDs.householdUnchecked)).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.needsConnection'))).toBeTruthy();
  });

  it('says the check failed, not that it needs a connection, when online', () => {
    render(note({ check: 'failed' }));

    expect(screen.getByTestId(recipesTestIDs.householdUnchecked)).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.checkFailed'))).toBeTruthy();
    expect(screen.queryByText(t('dietaryAlerts.needsConnection'))).toBeNull();

    fireEvent.press(screen.getByText(t('labels.tryAgain')));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('says without an account that the check needs one, only where there is something to check', () => {
    const { rerender } = renderOnDevice(note({ check: 'unchecked' }), {
      seed: [aDeviceProfile()],
    });
    expect(screen.getByText(t('dietaryAlerts.needsAccount'))).toBeTruthy();

    rerender(note({ check: 'unchecked', restrictionsApply: false }));
    expect(screen.queryByTestId(recipesTestIDs.householdUnchecked)).toBeNull();
  });

  it('offers no retry when the check needs a connection', () => {
    render(note({ check: 'unchecked' }));

    expect(screen.queryByText(t('labels.tryAgain'))).toBeNull();
  });

  it('shows nothing on a settled check, flagged or not, never calling the recipe safe', () => {
    const { rerender } = render(note({ flagged: true }));
    expect(screen.toJSON()).toBeNull();

    rerender(note());
    expect(screen.toJSON()).toBeNull();
  });

  it('says the recipe breaks a restriction no ingredient shows, on an earlier answer too', () => {
    const { rerender } = render(note({ breaksDiet: true }));
    expect(screen.getByText(t('recipes.breaksDiet'))).toBeTruthy();
    expect(screen.queryByText(t('dietaryAlerts.stale'))).toBeNull();

    rerender(note({ breaksDiet: true, check: 'stale' }));
    expect(screen.getByText(t('recipes.breaksDiet'))).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.stale'))).toBeTruthy();
  });

  it('notes an earlier answer, whether or not it flagged anything', () => {
    const { rerender } = render(note({ check: 'stale' }));
    expect(screen.getByTestId(recipesTestIDs.householdStale)).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.stale'))).toBeTruthy();

    rerender(note({ check: 'stale', flagged: true, restrictionsApply: false }));
    expect(screen.getByTestId(recipesTestIDs.householdStale)).toBeTruthy();
  });

  it('shows nothing on an earlier answer when no restriction can alert', () => {
    render(note({ check: 'stale', restrictionsApply: false }));

    expect(screen.toJSON()).toBeNull();
  });

  it('shows nothing while the check is out, or with no home to check against', () => {
    const { rerender } = render(note({ check: 'loading', flagged: true }));
    expect(screen.toJSON()).toBeNull();

    rerender(note({ check: 'none' }));
    expect(screen.toJSON()).toBeNull();
  });
});
