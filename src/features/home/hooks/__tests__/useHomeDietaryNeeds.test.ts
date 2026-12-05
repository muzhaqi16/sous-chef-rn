import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import {
  Diet,
  Intolerance,
  MembershipRole,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { useHomeDietaryNeeds } from '../useHomeDietaryNeeds';
import { t } from '#i18n';

/** The home held, its row stating these needs, and each member's row. */
const holdNeeds = (
  dietaryNeeds: {
    membership: {
      id: string;
      userId: string;
      role: MembershipRole;
      displayName: string | null;
    };
    restrictions: {
      id: string;
      diet: Diet | null;
      intolerance: Intolerance | null;
      healthGoal: null;
      item: { id: string; name: string } | null;
      severity: RestrictionSeverity;
    }[];
  }[],
) => {
  holdHomes([{ id: 'home-1', name: 'Home' }]);
  landListSeed({
    __typename: 'Home',
    id: 'home-1',
    dietaryNeeds: dietaryNeeds.map(({ membership, restrictions }) => ({
      membership: { id: membership.id },
      restrictions,
    })),
  });
  dietaryNeeds.forEach(({ membership }) =>
    landListSeed({ __typename: 'Membership', homeId: 'home-1', ...membership }),
  );
};

holdListsInReplica();

describe('useHomeDietaryNeeds', () => {
  it("groups each sharing member's needs strictest first, an avoided item by its name", () => {
    holdNeeds([
      {
        membership: {
          id: 'm-ana',
          userId: 'u-ana',
          role: MembershipRole.Member,
          displayName: 'Ana',
        },
        restrictions: [
          {
            id: 'r-1',
            diet: null,
            intolerance: Intolerance.Peanut,
            healthGoal: null,
            item: null,
            severity: RestrictionSeverity.Allergy,
          },
          {
            id: 'r-2',
            diet: null,
            intolerance: null,
            healthGoal: null,
            item: { id: 'bacon', name: 'Bacon' },
            severity: RestrictionSeverity.Preference,
          },
          {
            id: 'r-3',
            diet: Diet.Vegan,
            intolerance: null,
            healthGoal: null,
            item: null,
            severity: RestrictionSeverity.Preference,
          },
        ],
      },
    ]);
    const { result } = renderHookWithApollo(() =>
      useHomeDietaryNeeds('home-1'),
    );

    expect(result.current.state).toBe('ready');
    expect(result.current.members).toEqual([
      {
        membershipId: 'm-ana',
        userId: 'u-ana',
        role: MembershipRole.Member,
        displayName: 'Ana',
        groups: [
          {
            group: 'allergicTo',
            needs: [
              {
                id: 'r-1',
                label: t('recipes.intolerance.PEANUT'),
                severity: RestrictionSeverity.Allergy,
              },
            ],
          },
          {
            group: 'avoids',
            needs: [
              {
                id: 'r-2',
                label: 'Bacon',
                severity: RestrictionSeverity.Preference,
              },
            ],
          },
          {
            group: 'follows',
            needs: [
              {
                id: 'r-3',
                label: t('recipes.diet.VEGAN'),
                severity: RestrictionSeverity.Preference,
              },
            ],
          },
        ],
      },
    ]);
  });

  it('leaves a member out until their row lands', () => {
    holdHomes([{ id: 'home-1', name: 'Home' }]);
    landListSeed({
      __typename: 'Home',
      id: 'home-1',
      dietaryNeeds: [
        {
          membership: { id: 'm-new' },
          restrictions: [
            {
              id: 'r-1',
              diet: Diet.Vegan,
              intolerance: null,
              healthGoal: null,
              item: null,
              severity: RestrictionSeverity.Preference,
            },
          ],
        },
      ],
    });
    const { result } = renderHookWithApollo(() =>
      useHomeDietaryNeeds('home-1'),
    );

    expect(result.current.members).toEqual([]);
  });

  it('is empty, not failed, when nobody shares', () => {
    holdNeeds([]);
    const { result } = renderHookWithApollo(() =>
      useHomeDietaryNeeds('home-1'),
    );

    expect(result.current.state).toBe('empty');
    expect(result.current.members).toEqual([]);
  });
});
