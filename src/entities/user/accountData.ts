import { asc } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import { useUserId } from '#store/useAppStore';
import type { Account } from './domain/account';
import type { DietaryRestriction } from './domain/dietaryRestriction';
import { useAccountHeld, useAccountRow } from './accountRow';
import {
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
