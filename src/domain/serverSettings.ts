import { DEFAULT_CURRENCY } from '#entities/currency/domain/currency';
import type {
  PantryItemOrder,
  UnitSystem,
} from '#entities/account/domain/account';

/** The account settings the app writes, under the server's names. */
export interface SettingValues {
  isTutorialsEnabled: boolean;
  preferredUnitSystem: UnitSystem;
  /** A language tag, such as 'en' or 'en-US'. */
  locale: string;
  /** An IANA time zone, such as America/New_York. */
  timezone: string;
  isStoreModeEnabled: boolean;
  /** Null until the user answers the price prompt or flips the switch. */
  isBudgetAndPricesEnabled: boolean | null;
  /** An ISO 4217 code, such as EUR: what the server records a new cost in. */
  preferredCurrency: string;
  isShoppingListItemImagesEnabled: boolean;
  pantryItemOrder: PantryItemOrder;
}

/** An `updateSettings` input group. */
type SettingGroup = 'ui' | 'regional' | 'shopping' | 'pantry';

/**
 * Every account setting the app writes, by the `updateSettings` input group
 * that carries it. A new setting is a line here, selected on `account_row`
 * (`applyAccountSettings` does not compile without it).
 */
const SETTING_GROUPS = {
  isTutorialsEnabled: 'ui',
  preferredUnitSystem: 'regional',
  locale: 'regional',
  timezone: 'regional',
  isStoreModeEnabled: 'shopping',
  isBudgetAndPricesEnabled: 'shopping',
  preferredCurrency: 'regional',
  isShoppingListItemImagesEnabled: 'shopping',
  pantryItemOrder: 'pantry',
} satisfies Record<keyof SettingValues, SettingGroup>;

export type SettingKey = keyof SettingValues;

/** A change as `updateSettings` takes it: each setting in its group. */
type GroupedSettings = Partial<Record<SettingGroup, Partial<SettingValues>>>;

export const SETTING_KEYS = Object.keys(SETTING_GROUPS).filter(
  (key): key is SettingKey => key in SETTING_GROUPS,
);

/**
 * Settings sent only while the API is reachable, never queued: the currency
 * denominates what the server records next, so a queued pick would show money
 * in a currency the account does not hold.
 */
const SENT_ONLINE = { preferredCurrency: true } satisfies Partial<
  Record<SettingKey, true>
>;

type SentOnline = keyof typeof SENT_ONLINE;

/** A key the change leaves out. */
type Without<K extends SettingKey> = Partial<Record<K, never>>;

/**
 * A change to the account's settings. One sent only online goes alone, or a
 * setting beside it would be refused offline with it.
 */
export type SettingsChange =
  | (Partial<Omit<SettingValues, SentOnline>> & Without<SentOnline>)
  | {
      [K in SentOnline]: Pick<SettingValues, K> &
        Without<Exclude<SettingKey, K>>;
    }[SentOnline];

/** True when a change holds a setting that is never queued. */
export const sendsOnline = (updates: SettingsChange): boolean =>
  Object.keys(SENT_ONLINE).some(key => key in updates);

/**
 * The settings every host mirrors into its store, so a first paint needs no
 * settings read. Seeded at sign-in (`LoginUser` selects them too) and on each
 * settings read; a sign-out puts back these signed-out values.
 */
export const MIRRORED_SETTING_KEYS = [
  'isTutorialsEnabled',
  'isStoreModeEnabled',
  'isBudgetAndPricesEnabled',
  'preferredCurrency',
] satisfies SettingKey[];

export type MirroredSettings = Pick<
  SettingValues,
  (typeof MIRRORED_SETTING_KEYS)[number]
>;

export const MIRRORED_SETTINGS: MirroredSettings = {
  isTutorialsEnabled: true,
  isStoreModeEnabled: true,
  // Null until the user answers the price prompt or flips the switch.
  isBudgetAndPricesEnabled: null,
  preferredCurrency: DEFAULT_CURRENCY,
};

/** The server's values for settings no mirror holds, until the person changes them. */
export const UNMIRRORED_SETTING_DEFAULTS = {
  preferredUnitSystem: 'SYSTEM',
  isShoppingListItemImagesEnabled: true,
} satisfies Partial<SettingValues>;

/** The `updateSettings` input for a change, each setting in its group. */
export function settingsInput(
  updates: Partial<SettingValues>,
): GroupedSettings {
  const input: GroupedSettings = {};
  for (const key of SETTING_KEYS) {
    if (!(key in updates)) continue;
    const group = SETTING_GROUPS[key];
    input[group] = { ...input[group], [key]: updates[key] };
  }
  return input;
}

const copyStated = <K extends keyof MirroredSettings>(
  into: Partial<MirroredSettings>,
  from: Partial<MirroredSettings>,
  key: K,
) => {
  if (from[key] !== undefined) into[key] = from[key];
};

/**
 * What a refused change puts back in the mirror: the values it replaced, for
 * the settings that still show it. A later change of one stands.
 */
export function refusedMirror(
  replaced: Partial<MirroredSettings>,
  sent: Partial<MirroredSettings>,
  shown: Partial<MirroredSettings>,
): Partial<MirroredSettings> {
  const back: Partial<MirroredSettings> = {};
  for (const key of MIRRORED_SETTING_KEYS) {
    if (shown[key] === sent[key]) copyStated(back, replaced, key);
  }
  return back;
}

/** The mirrored settings a source states, leaving out any it doesn't. */
export function mirroredFrom(
  source: Partial<MirroredSettings> | null | undefined,
): Partial<MirroredSettings> {
  const mirrored: Partial<MirroredSettings> = {};
  if (!source) return mirrored;
  for (const key of MIRRORED_SETTING_KEYS) copyStated(mirrored, source, key);
  return mirrored;
}
