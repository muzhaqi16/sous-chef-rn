/** How a person reads weights and volumes; SYSTEM follows the device's region. */
export type UnitSystem = 'IMPERIAL' | 'METRIC' | 'SYSTEM';

/**
 * An account's locale in another language, its region and preferences kept:
 * `es-US` in `en` is `en-US`, as amounts are read by the region. A script
 * (`zh-Hant`) goes with the language it writes.
 */
export const localeInLanguage = (
  locale: string | null | undefined,
  language: string,
): string => {
  const [, kept = ''] =
    /^[a-z]{2,3}(?:-[a-z]{4}(?=-|$))?(-.+)?$/i.exec(locale ?? '') ?? [];
  return `${language}${kept}`;
};

/** Who may read a person's profile; PRIVATE is the person and admins only. */
export type ProfileVisibility = 'FRIENDS' | 'PRIVATE' | 'PUBLIC';

export const PROFILE_VISIBILITIES: readonly ProfileVisibility[] = [
  'FRIENDS',
  'PRIVATE',
  'PUBLIC',
];

/** A religious diet whose food rules a person follows; private to them. */
export type ReligiousDiet = 'HALAL' | 'KOSHER';

/** What a person says about themselves. */
export interface AccountProfile {
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly displayName: string | null;
  readonly bio: string | null;
  readonly avatar: string | null;
  readonly phone: string | null;
  /** A calendar date, `YYYY-MM-DD`. */
  readonly bornOn: string | null;
  readonly gender: string | null;
  readonly profileVisibility: ProfileVisibility;
}

/**
 * What an edit changes on the profile: a field left out is left as it is. The
 * avatar is set by confirming its upload, never by an edit.
 */
export type ProfileChanges = Partial<Omit<AccountProfile, 'avatar'>>;

/** What the person's pantries sort their items by, under the API's names. */
export type PantryItemOrderField =
  | 'ADDED_AT'
  | 'CREATED_AT'
  | 'CURRENT_QUANTITY'
  | 'EXPIRES_ON'
  | 'ITEM_NAME';

/** How the person's pantries list their items, on every device they use. */
export interface PantryItemOrder {
  readonly field: PantryItemOrderField;
  readonly direction: 'ASC' | 'DESC';
}

/** How the app reads for the person, on every device they use. */
export interface AccountSettings {
  readonly id: string;
  readonly isTutorialsEnabled: boolean;
  readonly preferredUnitSystem: UnitSystem;
  /** The system the device's region reads, which SYSTEM follows. */
  readonly deviceUnitSystem: UnitSystem;
  readonly isStoreModeEnabled: boolean;
  /** Null until the person answers the price prompt or flips the switch. */
  readonly isBudgetAndPricesEnabled: boolean | null;
  /** The ISO code money is kept and shown in. */
  readonly preferredCurrency: string;
  /** The IANA zone the account is timed in; "UTC" until a device writes its own. */
  readonly timezone: string;
  readonly isShoppingListItemImagesEnabled: boolean;
  readonly pantryItemOrder: PantryItemOrder;
}

/** What a person eats and plans for: daily goals and cooking limits. */
export interface DietaryProfile {
  readonly id: string;
  readonly calorieTarget: number | null;
  readonly proteinTarget: number | null;
  readonly carbsTarget: number | null;
  readonly fatTarget: number | null;
  /** How many people the person cooks for; null when not answered. */
  readonly cooksFor: number | null;
  readonly religiousDiet: ReligiousDiet | null;
  readonly maxCookTimeMinutes: number | null;
}

/** What an edit changes on the dietary profile; a null clears a field. */
export type DietaryProfileChanges = Partial<Omit<DietaryProfile, 'id'>>;

/** The signed-in person's account; a part is null until the server makes it. */
export interface Account {
  readonly id: string;
  readonly profile: AccountProfile | null;
  readonly settings: AccountSettings | null;
  readonly dietaryProfile: DietaryProfile | null;
  /** The home the account opens on; null with none. */
  readonly defaultHomeId: string | null;
}
