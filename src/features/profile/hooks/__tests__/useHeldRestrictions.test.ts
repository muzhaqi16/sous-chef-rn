import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useHeldRestrictions } from '../useHeldRestrictions';

describe('useHeldRestrictions', () => {
  it('names each restriction once, own and shared, and no health goal', () => {
    const { result } = renderHookOnDevice(() => useHeldRestrictions('home-1'), {
      seed: [
        anAccount({
          id: 'user-1',
          restrictions: [
            { id: 'r-veg', diet: 'VEGETARIAN' },
            { id: 'r-goal', healthGoal: 'LOW_CARB' },
            { id: 'r-halal', religiousDiet: 'HALAL' },
          ],
        }),
        aHome({
          id: 'home-1',
          members: [
            {
              userId: 'user-2',
              name: 'Sam',
              restrictions: [
                { id: 'r-veg-2', diet: 'VEGETARIAN' },
                { id: 'r-peanut', intolerance: 'PEANUT' },
              ],
            },
          ],
        }),
      ],
    });

    expect(result.current).toEqual({
      restrictions: [
        {
          diet: 'VEGETARIAN',
          religiousDiet: null,
          intolerance: null,
          item: null,
        },
        { diet: null, religiousDiet: 'HALAL', intolerance: null, item: null },
        { diet: null, religiousDiet: null, intolerance: 'PEANUT', item: null },
      ],
      complete: true,
    });
  });
});
