import { asc } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
import { heldIn } from '#replica/heldRows';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { serverRowOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { useServerChange } from '#replica/useServerChange';
import { useUserId } from '#store/useAppStore';
import type { Account } from './domain/account';
import type { BrandList } from './domain/brandList';
import type { DietaryRestriction } from './domain/dietaryRestriction';
import { useAccountHeld, useAccountRow } from './accountRow';
import {
  ACCOUNT_TABLE,
  BRAND_LIST_ENTRY_TABLE,
  BRAND_LIST_TABLE,
  brandListEntryRows,
  brandListRows,
  DIETARY_RESTRICTION_TABLE,
  dietaryRestrictionRows,
  type AccountRow,
  type DietaryRestrictionRow,
} from './accountRows.generated';

const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  profile: row.profile && {
    firstName: row.profile.firstName,
    lastName: row.profile.lastName,
    displayName: row.profile.displayName,
    bio: row.profile.bio,
    avatar: row.profile.avatar,
    phone: row.profile.phone,
    dateOfBirth: row.profile.dateOfBirth,
    gender: row.profile.gender,
    profileVisibility: row.profile.profileVisibility,
  },
  settings: row.settings && {
    id: row.settings.id,
    theme: row.settings.theme,
    compactMode: row.settings.compactMode,
    showTutorials: row.settings.showTutorials,
    preferredUnitSystem: row.settings.preferredUnitSystem,
    storeMode: row.settings.storeMode,
    budgetAndPrices: row.settings.budgetAndPrices,
    preferredCurrency: row.settings.preferredCurrency,
    timezone: row.settings.timezone,
  },
  dietaryProfile: row.dietaryProfile && {
    id: row.dietaryProfile.id,
    calorieTarget: row.dietaryProfile.calorieTarget,
    proteinTarget: row.dietaryProfile.proteinTarget,
    carbsTarget: row.dietaryProfile.carbsTarget,
    fatTarget: row.dietaryProfile.fatTarget,
    cooksFor: row.dietaryProfile.cooksFor,
    religiousDiet: row.dietaryProfile.religiousDiet,
    maxCookTimeMinutes: row.dietaryProfile.maxCookTimeMinutes,
  },
});

const catchUp = async () => {
  feedEngine.catchUp();
};

/**
 * The signed-in person's account, live; null until the device holds its row.
 * A screen waits for it only while the API is reachable; sign-in lands it.
 */
export function useAccount() {
  const row = useAccountRow(useUserId() ?? null);
  const offline = useIsApiUnavailable();
  return {
    account: row ? toAccount(row) : null,
    loading: !row && !offline,
    refetch: catchUp,
  };
}

const toRestriction = (row: DietaryRestrictionRow): DietaryRestriction => ({
  id: row.id,
  diet: row.diet,
  intolerance: row.intolerance,
  healthGoal: row.healthGoal,
  religiousDiet: row.religiousDiet,
  item: row.item && { id: row.item.id, name: row.item.name },
  severity: row.severity,
  notes: row.notes,
});

/**
 * The person's own restrictions, oldest first, live; `held` once the device
 * holds the account, so none read is none.
 */
export function useDietaryRestrictions(): {
  restrictions: readonly DietaryRestriction[];
  held: boolean;
} {
  const { values } = useTableRead<MappedRows<DietaryRestriction>>(
    heldReplica(),
    DIETARY_RESTRICTION_TABLE.name,
    'own-restrictions',
    (store, previous) =>
      mapRows(
        rowDb(store)
          .select()
          .from(dietaryRestrictionRows)
          .orderBy(
            asc(dietaryRestrictionRows.createdAt),
            asc(dietaryRestrictionRows.id),
          )
          .all(),
        previous,
        toRestriction,
      ),
    NO_MAPPED_ROWS,
  );
  return { restrictions: values, held: useAccountHeld() };
}

/** What the server screens suggestions by, as it holds it; null before the account is held. */
function screeningOf(store: RowStore, userId: string | null): string | null {
  const account = userId ? serverRowOf(store, ACCOUNT_TABLE, userId) : null;
  if (!account) return null;
  // A restriction carries no version, so its whole copy is compared.
  const restrictions = heldIn(store, [DIETARY_RESTRICTION_TABLE])
    .map(({ id }) => id)
    .sort()
    .flatMap(id => serverRowOf(store, DIETARY_RESTRICTION_TABLE, id) ?? []);
  return JSON.stringify([
    account.dietaryProfile?.religiousDiet ?? null,
    restrictions,
  ]);
}

/**
 * Runs `onChange` once the server's copy of what screens suggestions (the
 * religious diet and the restrictions) changes, by this device's write or
 * another's.
 */
export function useScreeningChange(onChange: () => void): void {
  const userId = useUserId() ?? null;
  const screening = useTableRead(
    heldReplica(),
    [ACCOUNT_TABLE.name, DIETARY_RESTRICTION_TABLE.name],
    `screening:${userId ?? ''}`,
    open => screeningOf(open, userId),
    null,
  );
  useServerChange(screening, onChange);
}

const NO_LISTS: readonly BrandList[] = [];

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name);

/** The lists and their brands, by name: neither row carries when it was made. */
const readBrandLists = (store: RowStore): readonly BrandList[] => {
  const db = rowDb(store);
  const entries = db.select().from(brandListEntryRows).all();
  return db
    .select()
    .from(brandListRows)
    .orderBy(asc(brandListRows.name), asc(brandListRows.id))
    .all()
    .map(list => ({
      id: list.id,
      name: list.name,
      enabled: list.enabled,
      brands: entries
        .filter(entry => entry.brandListId === list.id)
        .map(entry => ({
          entryId: entry.id,
          brandId: entry.brand.id,
          name: entry.brand.name,
          reason: entry.reason,
        }))
        .sort(byName),
    }));
};

/**
 * The person's own brand lists, live; `held` once the device holds the
 * account, so none read is none.
 */
export function useHeldBrandLists(): {
  lists: readonly BrandList[];
  held: boolean;
} {
  const lists = useTableRead(
    heldReplica(),
    [BRAND_LIST_TABLE.name, BRAND_LIST_ENTRY_TABLE.name],
    'brand-lists',
    readBrandLists,
    NO_LISTS,
  );
  return { lists, held: useAccountHeld() };
}
