import { MembershipRole } from '#graphql/generated/schemaTypes';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useMealPlanPermissions } from '../useMealPlanPermissions';

/** The viewer's role in `home-1`, as the device holds it. */
const inHome = (role: MembershipRole): Seed => aHome({ id: 'home-1', role });

const renderRights = (
  plan: Parameters<typeof useMealPlanPermissions>[0],
  ...seed: Seed[]
) =>
  renderHookOnDevice(() => useMealPlanPermissions(plan), {
    seed: [anAccount({ id: 'user-1' }), ...seed],
  });

describe('useMealPlanPermissions', () => {
  it('grants nothing with no plan', () => {
    const { result } = renderRights(null);

    expect(result.current).toEqual({
      canEdit: false,
      canDelete: false,
      canDuplicate: false,
      canGenerateShoppingList: false,
      canSaveAsTemplate: false,
      known: false,
    });
  });

  it("gives a home plan's owner every right, whatever their role", () => {
    const { result } = renderRights(
      { homeId: 'home-1', ownerId: 'user-1' },
      inHome(MembershipRole.Member),
    );

    expect(result.current.canEdit).toBe(true);
    expect(result.current.canDelete).toBe(true);
  });

  it("reads the viewer's role in the plan's home from its rows", () => {
    const { result } = renderRights(
      { homeId: 'home-1', ownerId: 'user-2' },
      inHome(MembershipRole.Guest),
    );

    expect(result.current.canEdit).toBe(false);
    expect(result.current.canDelete).toBe(false);
    expect(result.current.canGenerateShoppingList).toBe(true);
  });

  it.each([
    ['a personal plan', { homeId: null, ownerId: 'user-1' }, [], true],
    ["a plan's owner", { homeId: 'home-1', ownerId: 'user-1' }, [], true],
    [
      'a home held',
      { homeId: 'home-1', ownerId: 'user-2' },
      [inHome(MembershipRole.Guest)],
      true,
    ],
    ['a home not held', { homeId: 'home-1', ownerId: 'user-2' }, [], false],
  ])('says whether it knows them, for %s', (_, plan, seed, known) => {
    const { result } = renderRights(plan, ...seed);

    expect(result.current.known).toBe(known);
  });
});
