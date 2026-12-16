import React from 'react';
import { screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { homeTestIDs } from '#features/home/testIDs';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { HomeDietaryNeedsScreen } from '../HomeDietaryNeedsScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const route = {
  key: 'HomeDietaryNeeds',
  name: 'HomeDietaryNeeds',
  params: { homeId: 'home-1' },
};

describe('HomeDietaryNeedsScreen', () => {
  it('names each sharing member, the person as You, under what each need asks', () => {
    renderOnDevice(<HomeDietaryNeedsScreen route={route} />, {
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({
          id: 'home-1',
          isSharingDietaryNeeds: true,
          restrictions: [
            { id: 'r-3', healthGoal: 'LOW_CARB', severity: 'GOAL' },
          ],
          members: [
            {
              userId: 'user-2',
              name: 'Ana',
              restrictions: [
                { id: 'r-1', intolerance: 'PEANUT', severity: 'ALLERGY' },
                { id: 'r-2', item: { id: 'item-bacon', name: 'Bacon' } },
                { id: 'r-4', diet: 'VEGAN' },
              ],
            },
          ],
        }),
      ],
    });

    expect(
      screen.getByTestId(
        homeTestIDs.dietaryNeedsMember('member-home-1-user-2'),
      ),
    ).toBeTruthy();
    expect(screen.getByText('Ana')).toBeTruthy();
    expect(screen.getByText(t('homeDetail.youLabel'))).toBeTruthy();
    expect(
      screen.getByText(t('homeDietaryNeeds.group.allergicTo')),
    ).toBeTruthy();
    expect(screen.getByText(t('recipes.intolerance.PEANUT'))).toBeTruthy();
    expect(screen.getByText(t('homeDietaryNeeds.group.avoids'))).toBeTruthy();
    expect(screen.getByText('Bacon')).toBeTruthy();
    expect(screen.getByText(t('homeDietaryNeeds.group.follows'))).toBeTruthy();
    expect(screen.getByText(t('homeDietaryNeeds.group.goals'))).toBeTruthy();
    expect(screen.getByText(t('recipes.healthGoal.LOW_CARB'))).toBeTruthy();
    expect(
      screen.queryByText(t('homeDietaryNeeds.group.intolerantTo')),
    ).toBeNull();
  });

  it('says how sharing is turned on when nobody shares', () => {
    renderOnDevice(<HomeDietaryNeedsScreen route={route} />, {
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({ id: 'home-1', members: [{ userId: 'user-2', name: 'Ana' }] }),
      ],
    });

    expect(screen.getByText(t('homeDietaryNeeds.emptyTitle'))).toBeTruthy();
    expect(screen.getByText(t('homeDietaryNeeds.emptyBody'))).toBeTruthy();
  });
});
