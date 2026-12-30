import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import { translateIn } from '#i18n';
import { useHomeDietaryNeeds } from '../useHomeDietaryNeeds';

const t = translateIn('home');

describe("a home's dietary needs", () => {
  it("group each sharing member's needs strictest first, an avoided food by its name in the app's language", async () => {
    const { result } = renderHookOnDevice(() => useHomeDietaryNeeds('home-1'), {
      seed: [
        aHome({
          id: 'home-1',
          members: [
            {
              userId: 'user-2',
              name: 'Ana',
              restrictions: [
                { id: 'r-1', intolerance: 'PEANUT', severity: 'ALLERGY' },
                {
                  id: 'r-2',
                  item: {
                    id: 'item-bacon',
                    name: 'Bacon',
                    names: { es: 'Tocino' },
                  },
                },
                { id: 'r-3', diet: 'VEGAN' },
              ],
            },
          ],
        }),
      ],
    });

    expect(result.current.state).toBe('ready');
    expect(result.current.members).toEqual([
      {
        membershipId: 'member-home-1-user-2',
        userId: 'user-2',
        role: 'MEMBER',
        displayName: 'Ana',
        groups: [
          {
            group: 'allergicTo',
            needs: [
              {
                id: 'r-1',
                label: t('recipes.intolerance.PEANUT'),
                severity: 'ALLERGY',
              },
            ],
          },
          {
            group: 'avoids',
            needs: [{ id: 'r-2', label: 'Bacon', severity: 'PREFERENCE' }],
          },
          {
            group: 'follows',
            needs: [
              {
                id: 'r-3',
                label: t('recipes.diet.VEGAN'),
                severity: 'PREFERENCE',
              },
            ],
          },
        ],
      },
    ]);
    await inLanguage('es', () => {
      expect(result.current.members[0]?.groups[1]).toEqual({
        group: 'avoids',
        needs: [{ id: 'r-2', label: 'Tocino', severity: 'PREFERENCE' }],
      });
    });
  });

  it('are empty, not failed, when nobody shares any', () => {
    const { result } = renderHookOnDevice(() => useHomeDietaryNeeds('home-1'), {
      seed: [
        aHome({ id: 'home-1', members: [{ userId: 'user-2', name: 'Ana' }] }),
      ],
    });

    expect(result.current.state).toBe('empty');
    expect(result.current.members).toEqual([]);
  });
});
