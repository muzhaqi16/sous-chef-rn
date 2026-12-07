import type { AccountFields } from '#entities/user/accountRows.generated';
import { AppTheme, UnitSystem } from '#graphql/generated/schemaTypes';
import { seedAccount } from '#/test-utils/apolloMockProvider';
import { useStore } from '#store';

type Settings = NonNullable<AccountFields['settings']>;
/** What a seed states of the profile; the rest is completed from the SDL. */
type DietaryProfileSeed = Partial<NonNullable<AccountFields['dietaryProfile']>>;

/** Who the settings belong to when a suite has signed nobody in. */
const SETTINGS_OWNER = {
  id: 'user-1',
  email: 'cook@example.com',
  emailVerified: true,
  onBoarded: true,
};

/**
 * Seeds the signed-in account's settings whole on its row, so a settings
 * reader answers with no request; with nobody signed in, `user-1` is. Writing
 * it again changes a setting; `dietaryProfile`, when stated, lands beside them.
 * The suite opens the replica the row lands in.
 */
export function writeUserSettings(
  overrides: Partial<Omit<Settings, '__typename' | 'id'>> = {},
  { dietaryProfile }: { dietaryProfile?: DietaryProfileSeed | null } = {},
) {
  const userId = useStore.getState().user?.id ?? SETTINGS_OWNER.id;
  if (!useStore.getState().user) useStore.setState({ user: SETTINGS_OWNER });
  seedAccount({
    id: userId,
    defaultHomeId: null,
    ...(dietaryProfile === undefined ? {} : { dietaryProfile }),
    settings: {
      __typename: 'UserSettings',
      id: 'settings-1',
      theme: AppTheme.System,
      compactMode: false,
      showTutorials: true,
      shareUsageData: false,
      shareWithPartners: false,
      personalizedAds: false,
      preferredUnitSystem: UnitSystem.System,
      deviceUnitSystem: UnitSystem.Metric,
      language: 'en-US',
      timezone: 'America/New_York',
      preferredCurrency: 'USD',
      storeMode: true,
      budgetAndPrices: null,
      ...overrides,
    },
  });
}

/** `writeUserSettings` with a unit system, for `useReadingSystem`. */
export function writeUnitSystemSettings(
  preferredUnitSystem: UnitSystem,
  deviceUnitSystem: UnitSystem,
) {
  writeUserSettings({ preferredUnitSystem, deviceUnitSystem });
}
