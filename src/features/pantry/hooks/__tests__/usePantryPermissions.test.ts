import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry } from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { getPantryPermissions } from '#features/pantry/domain/pantryPermissions';
import { usePantryPermissions } from '../usePantryPermissions';

const permissionsOn = (seed: Seed[], pantryId?: string) =>
  renderHookOnDevice(() => usePantryPermissions(pantryId), { seed }).result
    .current;

const EVERYTHING = {
  canAddItems: true,
  canEditItems: true,
  canRemoveItems: true,
  canCreatePantry: true,
  canDeletePantry: true,
};

describe('usePantryPermissions', () => {
  // "Unknown" must not read as "denied": failing closed rendered UI that
  // looked live and did nothing.
  it('allows everything while no home is known', () => {
    expect(permissionsOn([anAccount({ id: 'user-1' })])).toEqual(EVERYTHING);
  });

  it("gives the home's owner everything", () => {
    expect(
      permissionsOn([anAccount({ id: 'user-1' }), aHome({ id: 'h1' })]),
    ).toEqual(EVERYTHING);
  });

  it('denies a guest granted nothing', () => {
    expect(
      permissionsOn([
        anAccount({ id: 'user-1' }),
        aHome({ id: 'h1', role: 'GUEST' }),
      ]),
    ).toEqual({
      canAddItems: false,
      canEditItems: false,
      canRemoveItems: false,
      canCreatePantry: false,
      canDeletePantry: false,
    });
  });
});

describe('usePantryPermissions of a pantry', () => {
  it.each([
    { pantry: 'the selected home', pantryId: 'mine', canEditItems: true },
    { pantry: 'another home', pantryId: 'theirs', canEditItems: false },
    { pantry: 'a home not held', pantryId: 'unheld', canEditItems: true },
  ])('reads the membership of its own home: $pantry', row => {
    expect(
      permissionsOn(
        [
          anAccount({ id: 'user-1' }),
          aHome({ id: 'h1', pantries: ['mine'] }),
          aHome({ id: 'h2', pantries: ['theirs'], role: 'GUEST' }),
          aPantry({ id: 'mine', homeId: 'h1', selected: true }),
          aPantry({ id: 'theirs', homeId: 'h2' }),
        ],
        row.pantryId,
      ).canEditItems,
    ).toBe(row.canEditItems);
  });
});

describe('getPantryPermissions', () => {
  // Creating a pantry is gated on canEditPantry, which a member holds by
  // default; removing is gated on canRemoveItems, which the API seeds false.
  it('lets a default member edit and create, but neither remove nor delete', () => {
    expect(getPantryPermissions({ role: 'MEMBER' })).toEqual({
      canAddItems: true,
      canEditItems: true,
      canRemoveItems: false,
      canCreatePantry: true,
      canDeletePantry: false,
    });
  });

  it('honours what a member is granted and denied', () => {
    expect(
      getPantryPermissions({
        role: 'MEMBER',
        canRemoveItems: true,
        canAddItems: false,
        canEditPantry: false,
      }),
    ).toMatchObject({
      canAddItems: false,
      canEditItems: false,
      canRemoveItems: true,
      canCreatePantry: false,
    });
  });

  it('honours an explicit grant on a guest, and only that', () => {
    expect(
      getPantryPermissions({ role: 'GUEST', canAddItems: true }),
    ).toMatchObject({ canAddItems: true, canEditItems: false });
  });

  it("gives an admin everything but deleting a pantry, the owner's alone", () => {
    expect(getPantryPermissions({ role: 'ADMIN' })).toEqual({
      ...EVERYTHING,
      canDeletePantry: false,
    });
  });
});
