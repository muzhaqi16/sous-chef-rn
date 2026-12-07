import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUserId } from '#store/useAppStore';
import type { Account } from './domain/account';
import { useAccountRow } from './accountRow';
import type { AccountRow } from './accountRows.generated';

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
    theme: row.settings.theme,
    compactMode: row.settings.compactMode,
    showTutorials: row.settings.showTutorials,
    preferredUnitSystem: row.settings.preferredUnitSystem,
    storeMode: row.settings.storeMode,
    budgetAndPrices: row.settings.budgetAndPrices,
    preferredCurrency: row.settings.preferredCurrency,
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
