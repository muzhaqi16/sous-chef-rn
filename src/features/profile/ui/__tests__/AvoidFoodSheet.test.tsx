'use no memo';

import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { t } from '#i18n';
import { RestrictionSeverity } from '#graphql/generated/schemaTypes';
import { profileTestIDs } from '#features/profile/testIDs';
import { SearchAvoidableFoodsDocument } from '#features/profile/ui/useAvoidFoodSearch.generated';
import { AvoidFoodSheet } from '../AvoidFoodSheet';

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

/** A server finding two bacons for any term. */
const findingBacon = () =>
  new EdgeServer().answers(SearchAvoidableFoodsDocument, {
    searchItemsConnection: {
      edges: [
        { node: { id: 'bacon', name: 'Bacon' } },
        { node: { id: 'turkey-bacon', name: 'Turkey Bacon' } },
      ],
    },
  }).link;

const sheet = (
  visible: boolean,
  onPick: (
    food: { id: string; name: string },
    severity: RestrictionSeverity,
  ) => Promise<boolean>,
  onDismiss = jest.fn(),
) => <AvoidFoodSheet visible={visible} onDismiss={onDismiss} onPick={onPick} />;

const searchFor = async (term: string) => {
  fireEvent.changeText(
    screen.getByTestId(profileTestIDs.avoidSearchInput),
    term,
  );
  await drainTimers();
  expect(screen.getByText('Bacon')).toBeTruthy();
};

const renderSheet = async (added: boolean) => {
  const onDismiss = jest.fn();
  const onPick = jest.fn().mockResolvedValue(added);
  renderOnDevice(sheet(true, onPick, onDismiss), { link: findingBacon() });
  await searchFor('bacon');
  return { onDismiss, onPick };
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AvoidFoodSheet', () => {
  it('names the choice of why the food is avoided', async () => {
    await renderSheet(true);

    const group = screen.getByLabelText(t('dietaryProfile.avoidSeverityLabel'));
    expect(group).toHaveProp('accessibilityRole', 'radiogroup');
  });

  it('avoids the picked food by default, then closes', async () => {
    const { onDismiss, onPick } = await renderSheet(true);

    fireEvent.press(screen.getByText('Bacon'));

    await drainTimers();
    expect(onDismiss).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bacon', name: 'Bacon' }),
      RestrictionSeverity.Preference,
    );
  });

  it('records an allergy when that is chosen first', async () => {
    const { onPick } = await renderSheet(true);

    fireEvent.press(
      screen.getByText(t('dietaryProfile.avoidSeverity.allergy')),
    );
    fireEvent.press(screen.getByText('Turkey Bacon'));

    await drainTimers();
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'turkey-bacon' }),
      RestrictionSeverity.Allergy,
    );
  });

  it('opens again at the mildest severity', async () => {
    const onPick = jest.fn().mockResolvedValue(true);
    const { rerender } = renderOnDevice(sheet(true, onPick), {
      link: findingBacon(),
    });
    fireEvent.press(
      screen.getByText(t('dietaryProfile.avoidSeverity.allergy')),
    );

    rerender(sheet(false, onPick));
    rerender(sheet(true, onPick));
    await searchFor('bacon');
    fireEvent.press(screen.getByText('Bacon'));

    await drainTimers();
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'bacon' }),
      RestrictionSeverity.Preference,
    );
  });

  it('stays open when the food could not be added', async () => {
    const { onDismiss, onPick } = await renderSheet(false);

    fireEvent.press(screen.getByText('Bacon'));

    await drainTimers();
    expect(onPick).toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
