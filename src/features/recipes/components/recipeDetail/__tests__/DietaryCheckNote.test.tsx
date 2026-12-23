import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { DietaryCheckNote } from '../DietaryCheckNote';

const t = translateIn('recipes');

const retry = jest.fn();

describe('DietaryCheckNote', () => {
  it('says a never-checked recipe needs a connection, never showing nothing', () => {
    render(
      <DietaryCheckNote
        check="unchecked"
        flagged={false}
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.getByTestId(recipesTestIDs.householdUnchecked)).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.needsConnection'))).toBeTruthy();
  });

  it('says the check failed, not that it needs a connection, when online', () => {
    render(
      <DietaryCheckNote
        check="failed"
        flagged={false}
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.getByTestId(recipesTestIDs.householdUnchecked)).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.checkFailed'))).toBeTruthy();
    expect(screen.queryByText(t('dietaryAlerts.needsConnection'))).toBeNull();

    fireEvent.press(screen.getByText(t('labels.tryAgain')));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('says without an account that the check needs one, only where there is something to check', () => {
    const note = (restrictionsApply: boolean) => (
      <DietaryCheckNote
        check="unchecked"
        flagged={false}
        restrictionsApply={restrictionsApply}
        onRetry={retry}
      />
    );
    const { rerender } = renderOnDevice(note(true), {
      seed: [aDeviceProfile()],
    });
    expect(screen.getByText(t('dietaryAlerts.needsAccount'))).toBeTruthy();

    rerender(note(false));
    expect(screen.queryByTestId(recipesTestIDs.householdUnchecked)).toBeNull();
  });

  it('offers no retry when the check needs a connection', () => {
    render(
      <DietaryCheckNote
        check="unchecked"
        flagged={false}
        restrictionsApply
        onRetry={retry}
      />,
    );

    expect(screen.queryByText(t('labels.tryAgain'))).toBeNull();
  });

  it('shows nothing on a settled check, flagged or not, never calling the recipe safe', () => {
    const { rerender } = render(
      <DietaryCheckNote
        check="checked"
        flagged
        restrictionsApply
        onRetry={retry}
      />,
    );
    expect(screen.toJSON()).toBeNull();

    rerender(
      <DietaryCheckNote
        check="checked"
        flagged={false}
        restrictionsApply
        onRetry={retry}
      />,
    );
    expect(screen.toJSON()).toBeNull();
  });

  it('notes an earlier answer, whether or not it flagged anything', () => {
    const { rerender } = render(
      <DietaryCheckNote
        check="stale"
        flagged={false}
        restrictionsApply
        onRetry={retry}
      />,
    );
    expect(screen.getByTestId(recipesTestIDs.householdStale)).toBeTruthy();
    expect(screen.getByText(t('dietaryAlerts.stale'))).toBeTruthy();

    rerender(
      <DietaryCheckNote
        check="stale"
        flagged
        restrictionsApply={false}
        onRetry={retry}
      />,
    );
    expect(screen.getByTestId(recipesTestIDs.householdStale)).toBeTruthy();
  });

  it('shows nothing on an earlier answer when no restriction can alert', () => {
    render(
      <DietaryCheckNote
        check="stale"
        flagged={false}
        restrictionsApply={false}
        onRetry={retry}
      />,
    );

    expect(screen.toJSON()).toBeNull();
  });

  it('shows nothing while the check is out, or with no home to check against', () => {
    const { rerender } = render(
      <DietaryCheckNote
        check="loading"
        flagged
        restrictionsApply
        onRetry={retry}
      />,
    );
    expect(screen.toJSON()).toBeNull();

    rerender(
      <DietaryCheckNote
        check="none"
        flagged={false}
        restrictionsApply
        onRetry={retry}
      />,
    );
    expect(screen.toJSON()).toBeNull();
  });
});
