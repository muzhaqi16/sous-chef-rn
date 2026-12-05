import { renderHook } from '@testing-library/react-native';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { useMealPlanPermissions } from '../useMealPlanPermissions';

holdListsInReplica();

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
});

/** The viewer's role in `home-1`, as the device holds it. */
const inHome = (role: MembershipRole) => {
  holdHomes([{ id: 'home-1', name: 'Home', role }]);
};

describe('useMealPlanPermissions', () => {
  it('returns all false when mealPlan is null', () => {
    const { result } = renderHook(() => useMealPlanPermissions(null));

    expect(result.current).toEqual({
      canEdit: false,
      canDelete: false,
      canDuplicate: false,
      canGenerateShoppingList: false,
      canSaveAsTemplate: false,
    });
  });

  it('returns full permissions for personal plan (no homeId)', () => {
    const { result } = renderHook(() =>
      useMealPlanPermissions({ homeId: null, user: { id: 'other-user' } }),
    );

    expect(result.current.canEdit).toBe(true);
    expect(result.current.canDelete).toBe(true);
    expect(result.current.canDuplicate).toBe(true);
  });

  it('returns full permissions for plan owner in home', () => {
    inHome(MembershipRole.Member);
    const { result } = renderHook(() =>
      useMealPlanPermissions({ homeId: 'home-1', user: { id: 'user-1' } }),
    );

    expect(result.current.canEdit).toBe(true);
    expect(result.current.canDelete).toBe(true);
  });

  it('reads the viewer role in the plan home from its rows', () => {
    inHome(MembershipRole.Guest);
    const { result } = renderHook(() =>
      useMealPlanPermissions({ homeId: 'home-1', user: { id: 'other-user' } }),
    );

    expect(result.current.canEdit).toBe(false);
    expect(result.current.canDelete).toBe(false);
    expect(result.current.canGenerateShoppingList).toBe(true);
  });

  it('returns no permissions when the viewer is not in the plan home', () => {
    const { result } = renderHook(() =>
      useMealPlanPermissions({ homeId: 'home-1', user: { id: 'other-user' } }),
    );

    expect(result.current.canEdit).toBe(false);
    expect(result.current.canDelete).toBe(false);
    expect(result.current.canGenerateShoppingList).toBe(false);
  });
});
