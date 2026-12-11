import { anAccount, type RestrictionSeed } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useRestrictionsInPlay } from '../useRestrictionsInPlay';

const peanutAllergy: RestrictionSeed = {
  id: 'r-peanut',
  intolerance: 'PEANUT',
  severity: 'ALLERGY',
};
const lowCarbGoal: RestrictionSeed = {
  id: 'r-goal',
  healthGoal: 'LOW_CARB',
  severity: 'GOAL',
};

const owning = (...restrictions: RestrictionSeed[]) =>
  anAccount({ id: 'user-1', restrictions });

/** The home held, a member sharing `restrictions` with it. */
const homeSharing = (...restrictions: RestrictionSeed[]) =>
  aHome({
    id: 'home-1',
    members: [{ userId: 'user-2', name: 'Sam', restrictions }],
  });

const inPlay = (...seed: Seed[]) =>
  renderHookOnDevice(() => useRestrictionsInPlay('home-1'), { seed }).result
    .current;

describe('useRestrictionsInPlay', () => {
  it('is in play with the user’s own restriction', () => {
    expect(inPlay(owning(peanutAllergy), homeSharing())).toBe(true);
  });

  it('is in play with only a member’s shared restriction', () => {
    expect(inPlay(owning(), homeSharing(peanutAllergy))).toBe(true);
  });

  it('is not in play when the only restriction is a health goal', () => {
    expect(inPlay(owning(lowCarbGoal), homeSharing())).toBe(false);
  });

  it('is not in play with no restriction anywhere', () => {
    expect(inPlay(owning(), homeSharing())).toBe(false);
  });

  it('is unknown while the home is not held yet', () => {
    expect(inPlay(owning())).toBeNull();
  });
});
