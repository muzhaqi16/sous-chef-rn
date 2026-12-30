import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { asc } from 'drizzle-orm';
import { updateUserPreferencesWrite } from '#apollo/pendingWrites/sharedWrites';
import {
  sendLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import {
  mirroredFrom,
  refusedMirror,
  sendsOnline,
  settingsInput,
  type SettingsChange,
  type SettingValues,
} from '#domain/serverSettings';
import { getResolvedLanguage, t as translate, useTranslation } from '#i18n';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { heldIn } from '#replica/heldRows';
import type { TableNames } from '#replica/localReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { serverRowOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { useServerChange } from '#replica/useServerChange';
import {
  mirrorSettings,
  mirroredSettings,
  usesWithoutAccount,
  viewerId,
} from '#store/accessors';
import { useUserId, useIsApiUnavailable } from '#store/useAppStore';
import { snapshotFields } from '#utils/snapshotFields';
import { localeInLanguage, type Account } from './domain/account';
import type { AccountPartInputs } from './accountWrites';
import type { BrandList } from './domain/brandList';
import type { DietaryRestriction } from './domain/dietaryRestriction';
import {
  heldAccountRow,
  rereadAccountRow,
  useAccountHeld,
  useAccountRow,
} from './accountRow';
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
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';

const toAccount = (row: AccountRow): Account => ({
  id: row.id,
  profile: row.profile && {
    firstName: row.profile.firstName,
    lastName: row.profile.lastName,
    displayName: row.profile.displayName,
    bio: row.profile.bio,
    avatar: row.profile.avatar,
    phone: row.profile.phone,
    bornOn: row.profile.bornOn,
    gender: row.profile.gender,
    profileVisibility: row.profile.profileVisibility,
  },
  settings: row.settings && {
    id: row.settings.id,
    isTutorialsEnabled: row.settings.isTutorialsEnabled,
    preferredUnitSystem: row.settings.preferredUnitSystem,
    deviceUnitSystem: row.settings.deviceUnitSystem,
    isStoreModeEnabled: row.settings.isStoreModeEnabled,
    isBudgetAndPricesEnabled: row.settings.isBudgetAndPricesEnabled,
    preferredCurrency: row.settings.preferredCurrency,
    timezone: row.settings.timezone,
    isShoppingListItemImagesEnabled:
      row.settings.isShoppingListItemImagesEnabled,
    pantryItemOrder: {
      field: row.settings.pantryItemOrder.field,
      direction: row.settings.pantryItemOrder.direction,
    },
  },
  dietaryProfile: row.dietaryProfile && {
    id: row.dietaryProfile.id,
    calorieTarget: row.dietaryProfile.calorieTarget,
    proteinTarget: row.dietaryProfile.proteinTargetGrams,
    carbsTarget: row.dietaryProfile.carbsTargetGrams,
    fatTarget: row.dietaryProfile.fatTargetGrams,
    cooksFor: row.dietaryProfile.cooksFor,
    religiousDiet: row.dietaryProfile.religiousDiet,
    // A limit of 0 fits no recipe, so it reads as none.
    maxCookTimeMinutes:
      row.dietaryProfile.maxCookTimeMinutes === 0
        ? null
        : row.dietaryProfile.maxCookTimeMinutes,
  },
  defaultHomeId: row.defaultHomeId,
});

/**
 * The signed-in person's account, live; null until the device holds its row.
 * A screen waits for it only while the API is reachable; sign-in lands it.
 */
export function useAccount() {
  const row = useAccountRow(useUserId() ?? null);
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  return {
    account: row ? toAccount(row) : null,
    loading: heldReadLoading({ held: !!row, offline, stalled }),
    refetch: readFeedAgain,
  };
}

/**
 * Shows a confirmed profile photo as the account's avatar at once, landed as
 * the server's: the confirm answers only its URL. `profile` is one column, so
 * it lands over the server's copy, never one holding a pending edit.
 */
export function useLandConfirmedAvatar(): (url: string) => void {
  const userId = useUserId();
  return url => {
    const store = heldReplica();
    const writes = heldReplicaWrites();
    const held =
      store && userId ? serverRowOf(store, ACCOUNT_TABLE, userId) : null;
    if (!writes || !held?.profile) return;
    writes.applyServer({
      rows: [
        {
          table: ACCOUNT_TABLE.name,
          row: { id: held.id, profile: { ...held.profile, avatar: url } },
        },
      ],
    });
  };
}

/**
 * Asks the server for the account again: whether its address is verified now.
 * Null when the read failed.
 */
export function useRereadAccount(): () => Promise<{
  id: string;
  isEmailVerified: boolean;
} | null> {
  const client = useApolloClient();
  return async () => {
    const row = await rereadAccountRow(client);
    return row && { id: row.id, isEmailVerified: row.isEmailVerified === true };
  };
}

/** A settings change as the account's row holds it. */
const rowFieldsOf = ({
  pantryItemOrder,
  ...rest
}: SettingsChange): AccountPartInputs<'settings'>['fields'] => ({
  ...rest,
  ...(pantryItemOrder && {
    pantryItemOrder: {
      __typename: 'PantryItemOrderPreference',
      ...pantryItemOrder,
    },
  }),
});

/**
 * The one writer of the account's settings; true when the change counts as
 * saved, queued included. A setting that is never queued (`sendsOnline`) is put
 * back when it cannot be sent, unless the phone is its only home.
 */
export async function applyAccountSettings(
  client: ApolloClient,
  updates: SettingsChange,
  settle: WriteSettle,
): Promise<boolean> {
  const userId = viewerId() ?? undefined;
  const settings = userId ? heldAccountRow(userId)?.settings : null;
  // The store's mirror is no row, so its refusal is put back here.
  const previous = snapshotFields<SettingValues>(
    settings ?? mirroredSettings(),
    updates,
  );
  mirrorSettings(mirroredFrom(updates));

  const settled = await sendLocalWrite(
    client.cache,
    updateUserPreferencesWrite,
    { input: settingsInput(updates) },
    write =>
      client.mutate({ mutation: UpdateUserPreferencesDocument, ...write }),
    settle,
    { userId, fields: rowFieldsOf(updates) },
    sendsOnline(updates) && !usesWithoutAccount() ? { online: true } : {},
  );
  const landed = settled.status !== 'failed';
  if (!landed) {
    mirrorSettings(
      refusedMirror(
        mirroredFrom(previous),
        mirroredFrom(updates),
        mirroredSettings(),
      ),
    );
  }
  return landed;
}

/**
 * Records the language the app shows on the account, unless the account's tag
 * already names it (`en-US` names `en`). The server reads only the tag's
 * region, for a device that named none, so that is kept. A refusal is left
 * unsaid: the device keeps its language.
 */
export function recordAppLanguage(client: ApolloClient, userId: string): void {
  const language = getResolvedLanguage();
  const held = heldAccountRow(userId)?.settings?.locale;
  if (held?.split('-')[0] === language) return;
  void applyAccountSettings(
    client,
    { locale: localeInLanguage(held, language) },
    { fallback: translate('settings.updateFailed'), present: 'none' },
  );
}

/** The account-settings writer, for a component; its settle is the only alerter. */
export function useUpdateSettings() {
  const { t } = useTranslation('common');
  const client = useApolloClient();

  const updateSettings = (
    updates: SettingsChange,
    failureMessage: string = t('settings.updateFailed'),
  ): Promise<boolean> =>
    applyAccountSettings(client, updates, { fallback: failureMessage });

  return { updateSettings };
}

const toRestriction = (row: DietaryRestrictionRow): DietaryRestriction => ({
  id: row.id,
  diet: row.diet,
  intolerance: row.intolerance,
  healthGoal: row.healthGoal,
  religiousDiet: row.religiousDiet,
  item: row.item && {
    id: row.item.id,
    name: row.item.name,
    displayNames: row.item.displayNames,
  },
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
  return {
    restrictions: values,
    held: useAccountHeld([DIETARY_RESTRICTION_TABLE.name]),
  };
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
 * The server's copy of what screens recipes for the person (the religious diet
 * and the restrictions), as a key that changes with it, by this device's write
 * or another's; null before the account is held.
 */
export function useScreening(): string | null {
  const userId = useUserId() ?? null;
  return useTableRead(
    heldReplica(),
    [ACCOUNT_TABLE.name, DIETARY_RESTRICTION_TABLE.name],
    `screening:${userId ?? ''}`,
    open => screeningOf(open, userId),
    null,
  );
}

/** Runs `onChange` once `useScreening`'s key changes. */
export function useScreeningChange(onChange: () => void): void {
  useServerChange(useScreening(), onChange);
}

/** The person's nutrition targets as the server holds them; null before the account is held. */
function targetsOf(store: RowStore, userId: string | null): string | null {
  const account = userId ? serverRowOf(store, ACCOUNT_TABLE, userId) : null;
  if (!account) return null;
  const profile = account.dietaryProfile;
  return JSON.stringify([
    profile?.calorieTarget ?? null,
    profile?.proteinTargetGrams ?? null,
    profile?.carbsTargetGrams ?? null,
    profile?.fatTargetGrams ?? null,
  ]);
}

/** Runs `onChange` once the server holds other nutrition targets for the person. */
export function useNutritionTargetsChange(onChange: () => void): void {
  const userId = useUserId() ?? null;
  const targets = useTableRead(
    heldReplica(),
    ACCOUNT_TABLE.name,
    `nutrition-targets:${userId ?? ''}`,
    open => targetsOf(open, userId),
    null,
  );
  useServerChange(targets, onChange);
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
      isEnabled: list.isEnabled,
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

const BRAND_LIST_TABLES: TableNames = [
  BRAND_LIST_TABLE.name,
  BRAND_LIST_ENTRY_TABLE.name,
];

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
    BRAND_LIST_TABLES,
    'brand-lists',
    readBrandLists,
    NO_LISTS,
  );
  return { lists, held: useAccountHeld(BRAND_LIST_TABLES) };
}
