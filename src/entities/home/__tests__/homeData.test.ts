import { act, renderHook } from '@testing-library/react-native';
import { feedEngine } from '#apollo/feed/feedEngine';
import { aHome } from '#/test-utils/builders/home';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  heldDefaultPantryId,
  holdsHome,
  isOnlyHeldHome,
  pantryInHome,
  readInDefaultPantryId,
  useHomeListings,
  useHomeMember,
  useMembersOf,
  useMembershipOf,
  useRolesOf,
} from '../homeData';

describe('home data', () => {
  it('reads a member in the app’s terms', () => {
    seedDevice(
      aHome({
        id: 'home-1',
        members: [{ userId: 'user-2', name: 'Sam', role: 'ADMIN' }],
      }),
    );

    const { result } = renderHook(() => useHomeMember('member-home-1-user-2'));

    // No `version`: the lock a write sends stays with the data layer.
    expect(result.current).toEqual({
      id: 'member-home-1-user-2',
      homeId: 'home-1',
      userId: 'user-2',
      role: 'ADMIN',
      displayName: 'Sam',
      isSharingDietaryNeeds: true,
      canViewPantry: true,
      canAddItems: true,
      canRemoveItems: true,
      canEditPantry: true,
      canInviteOthers: false,
      canManageHome: false,
      user: { id: 'user-2', displayName: 'Sam', profile: null },
    });
  });

  it('lists a home’s members by membership id, and no other home’s', () => {
    seedDevice(
      aHome({ id: 'home-2', members: [{ userId: 'user-4', name: 'Kim' }] }),
      aHome({
        id: 'home-1',
        members: [
          { userId: 'user-3', name: 'Ray' },
          { userId: 'user-2', name: 'Sam' },
        ],
      }),
    );

    const { result } = renderHook(() => useMembersOf('home-1'));

    expect(result.current.map(member => member.userId)).toEqual([
      'user-1',
      'user-2',
      'user-3',
    ]);
  });

  it('keeps an unchanged member’s value when another member changes', () => {
    seedDevice(
      aHome({
        id: 'home-1',
        members: [
          { userId: 'user-2', name: 'Sam' },
          { userId: 'user-3', name: 'Ray' },
        ],
      }),
    );
    const { result, rerender } = renderHook(() => useMembersOf('home-1'));
    rerender({});
    const [, kept] = result.current;

    act(() => {
      seedDevice(
        aHome({
          id: 'home-1',
          members: [
            { userId: 'user-2', name: 'Sam' },
            { userId: 'user-3', name: 'Raymond' },
          ],
        }),
      );
    });

    expect(result.current[1]).toBe(kept);
    expect(result.current[2]?.displayName).toBe('Raymond');
  });

  it('reads a person’s membership of a home, and none of a home they are not in', () => {
    seedDevice(
      aHome({ id: 'home-1', role: 'GUEST' }),
      aHome({ id: 'home-2', members: [{ userId: 'user-2', name: 'Sam' }] }),
    );

    const { result } = renderHook(() => ({
      guest: useMembershipOf('home-1', 'user-1'),
      member: useMembershipOf('home-2', 'user-2'),
      stranger: useMembershipOf('home-1', 'user-2'),
    }));

    expect(result.current.guest?.role).toBe('GUEST');
    expect(result.current.member?.id).toBe('member-home-2-user-2');
    expect(result.current.stranger).toBeNull();
  });

  it('reads a person’s role in each of their homes', () => {
    seedDevice(
      aHome({ id: 'home-1', role: 'ADMIN' }),
      aHome({ id: 'home-2' }),
      aHome({ id: 'home-3', members: [{ userId: 'user-2', name: 'Sam' }] }),
    );

    const { result } = renderHook(() => useRolesOf('user-2'));

    expect([...result.current]).toEqual([['home-3', 'MEMBER']]);
  });
});

describe('home listings', () => {
  const listings = (defaultHomeId: string | null = null) =>
    renderHook(() =>
      useHomeListings({
        active: true,
        userId: 'user-1',
        defaultHomeId,
        offline: false,
      }),
    );

  it('answers nothing until every home the person reaches is held', () => {
    seedDevice();
    const { result } = listings('home-2');
    expect(result.current).toMatchObject({ homes: undefined, loading: true });

    act(() => {
      seedDevice(
        aHome({
          id: 'home-1',
          name: 'Flat',
          pantries: ['pantry-1', 'pantry-2'],
          members: [{ userId: 'user-2', name: 'Sam' }],
        }),
        aHome({ id: 'home-2', name: 'Cabin', role: 'MEMBER' }),
      );
    });

    expect(result.current.loading).toBe(false);
    expect(
      result.current.homes?.map(home => ({
        name: home.name,
        isDefault: home.isDefault,
        mine: [home.myMembership?.id, home.myMembership?.role],
        pantries: home.pantries.map(pantry => pantry.id),
        memberCount: home.memberCount,
      })),
    ).toEqual([
      {
        name: 'Flat',
        isDefault: false,
        mine: ['member-home-1', 'OWNER'],
        pantries: ['pantry-1', 'pantry-2'],
        memberCount: 2,
      },
      {
        name: 'Cabin',
        isDefault: true,
        mine: ['member-home-2', 'MEMBER'],
        pantries: [],
        memberCount: 1,
      },
    ]);
  });

  it("reads a home's default pantry, and judges a pantry's home only once every pantry is held", () => {
    seedDevice();
    expect(pantryInHome('home-1', 'pantry-9')).toBe('unknown');

    seedDevice(aHome({ id: 'home-1', pantries: ['pantry-1', 'pantry-2'] }));
    expect(isOnlyHeldHome('home-1')).toBe(true);
    seedDevice(aHome({ id: 'home-2', pantries: ['pantry-3'] }));

    expect(isOnlyHeldHome('home-1')).toBe(false);
    expect(heldDefaultPantryId('home-1')).toBe('pantry-1');
    expect(heldDefaultPantryId('home-9')).toBeNull();
    expect(pantryInHome('home-1', 'pantry-2')).toBe('valid');
    expect(pantryInHome('home-2', 'pantry-2')).toBe('invalid');
    expect(pantryInHome('home-1', 'pantry-9')).toBe('invalid');
  });
});

describe('a joined home', () => {
  afterEach(() => jest.restoreAllMocks());

  // The default-home guard swaps out a selected home the device does not hold.
  it('is held once the feed reads its row in', async () => {
    seedDevice();
    const catchUp = jest.spyOn(feedEngine, 'catchUp').mockImplementation(() => {
      seedDevice(aHome({ id: 'home-2', pantries: ['pantry-2'] }));
    });

    await expect(holdsHome('home-2')).resolves.toBe(true);
    expect(catchUp).toHaveBeenCalled();
    await expect(readInDefaultPantryId('home-2')).resolves.toBe('pantry-2');
  });

  it('waits for the row of a read still running', async () => {
    seedDevice();
    jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    jest
      .spyOn(feedEngine, 'whenSettled')
      .mockReturnValue(new Promise(() => {}));

    const held = holdsHome('home-2');
    seedDevice(aHome({ id: 'home-2' }));

    await expect(held).resolves.toBe(true);
  });

  it('is not held when the pass ends without it', async () => {
    seedDevice();
    jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    jest.spyOn(feedEngine, 'whenSettled').mockResolvedValue({});

    await expect(holdsHome('home-2')).resolves.toBe(false);
    await expect(readInDefaultPantryId('home-2')).resolves.toBeNull();
  });
});
