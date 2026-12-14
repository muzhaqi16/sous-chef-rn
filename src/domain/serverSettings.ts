import type { AppTheme, UnitSystem } from '#entities/account/domain/account';

/** The account settings the app writes, under the server's names. */
export interface SettingValues {
  theme: AppTheme;
  compactMode: boolean;
  showTutorials: boolean;
  preferredUnitSystem: UnitSystem;
  /** A language tag, such as 'en' or 'en-US'. */
  language: string;
  /** An IANA time zone, such as America/New_York. */
  timezone: string;
  storeMode: boolean;
  /** Null until the user answers the price prompt or flips the switch. */
  budgetAndPrices: boolean | null;
}

/** An `updateSettings` input group. */
type SettingGroup = 'ui' | 'regional' | 'shopping';

/**
 * Every account setting the app writes, by the `updateSettings` input group
 * that carries it. A new setting is a line here, selected on `account_row`
 * (`applyAccountSettings` does not compile without it).
 */
const SETTING_GROUPS = {
  theme: 'ui',
  compactMode: 'ui',
  showTutorials: 'ui',
  preferredUnitSystem: 'regional',
  language: 'regional',
  timezone: 'regional',
  storeMode: 'shopping',
  budgetAndPrices: 'shopping',
} satisfies Record<keyof SettingValues, SettingGroup>;

export type SettingKey = keyof SettingValues;

/** A change as `updateSettings` takes it: each setting in its group. */
type GroupedSettings = Partial<Record<SettingGroup, Partial<SettingValues>>>;

export const SETTING_KEYS = Object.keys(SETTING_GROUPS).filter(
  (key): key is SettingKey => key in SETTING_GROUPS,
);

/**
 * The settings every host mirrors into its store, so a first paint needs no
 * settings read. Seeded at sign-in (`LoginUser` selects them too) and on each
 * settings read; a sign-out puts back these signed-out values.
 */
export const MIRRORED_SETTING_KEYS = [
  'showTutorials',
  'storeMode',
  'budgetAndPrices',
] satisfies SettingKey[];

export type MirroredSettings = Pick<
  SettingValues,
  (typeof MIRRORED_SETTING_KEYS)[number]
>;

export const MIRRORED_SETTINGS: MirroredSettings = {
  showTutorials: true,
  storeMode: true,
  // Null until the user answers the price prompt or flips the switch.
  budgetAndPrices: null,
};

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
