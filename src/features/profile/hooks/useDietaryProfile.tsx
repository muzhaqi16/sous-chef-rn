import { useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import type { ApolloCache } from '@apollo/client';
import { useUser } from '#store/useAppStore';
import { useDataState } from '#hooks/data/useDataState';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useAccountHeld, useAccountRow } from '#entities/user/accountRow';
import type { DietaryRestrictionFields } from '#entities/user/accountRows.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import type {
  Diet,
  Intolerance,
  HealthGoal,
  ReligiousDiet,
  RestrictionKindInput,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation } from '#i18n';
import {
  addDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  updateDietaryProfileWrite,
} from '#features/profile/offline/localWrites';
import { useOwnRestrictions } from '#features/profile/offline/useRowRestrictions';
import { UseDietaryProfile_HeldItemFragmentDoc } from './useDietaryProfile.generated';

export interface DietaryRestriction {
  id: string;
  diet?: Diet | null;
  intolerance?: Intolerance | null;
  healthGoal?: HealthGoal | null;
  religiousDiet?: ReligiousDiet | null;
  /** The avoided catalog item, as the root the server stored. */
  item?: { id: string; name: string } | null;
  severity: RestrictionSeverity;
  notes?: string | null;
}

export interface DietaryProfileData {
  id: string;
  restrictions: DietaryRestriction[];
  calorieTarget?: number | null;
  proteinTarget?: number | null;
  carbsTarget?: number | null;
  fatTarget?: number | null;
  /** How many people the user cooks for; null when not answered. */
  cooksFor?: number | null;
  /** A religious diet the user follows, private to them; null when none. */
  religiousDiet: ReligiousDiet | null;
  maxCookTimeMinutes?: number | null;
}

export type DietaryProfileValues = Omit<DietaryProfileData, 'id'>;

/** What the server creates a profile with (`DietaryProfileRepository`). */
const DIETARY_PROFILE_DEFAULTS: DietaryProfileValues = {
  restrictions: [],
  maxCookTimeMinutes: null,
  religiousDiet: null,
};

/**
 * The restriction's row as it shows before its answer; none for a food the
 * cache has never read, whose name only the answer can give.
 */
function restrictionRow(
  cache: ApolloCache,
  id: string,
  kind: RestrictionKindInput,
  severity: RestrictionSeverity,
  notes: string | undefined,
): DietaryRestrictionFields | undefined {
  const itemId = kind.item;
  const cacheId = itemId
    ? cache.identify({ __typename: 'Item', id: itemId })
    : undefined;
  const item = cacheId
    ? cache.readFragment({
        id: cacheId,
        fragment: UseDietaryProfile_HeldItemFragmentDoc,
        fragmentName: 'useDietaryProfile_heldItem',
        optimistic: true,
      })
    : null;
  if (itemId && !item) return undefined;
  return {
    id,
    createdAt: new Date().toISOString(),
    diet: kind.diet ?? null,
    healthGoal: kind.healthGoal ?? null,
    intolerance: kind.intolerance ?? null,
    religiousDiet: kind.religiousDiet ?? null,
    item,
    severity,
    notes: notes ?? null,
  };
}

const catchUp = async () => {
  feedEngine.catchUp();
};

/**
 * Every write resolves to `true` once it landed or is queued and `false` when
 * it failed. A failure is alerted here, except a removal: its screen names it.
 */
export const useDietaryProfile = () => {
  const { t } = useTranslation();
  const user = useUser();
  const client = useApolloClient();
  const part = useAccountRow(user?.id ?? null)?.dietaryProfile ?? null;
  const restrictions = useOwnRestrictions();
  const held = useAccountHeld();
  const offline = useIsApiUnavailable();
  const loading = !held && !offline;
  const state = useDataState({
    loading,
    hasResult: held,
    isEmpty: false,
    skipped: !user?.id,
  });

  // The account carries a profile from its creation; a first write makes one
  // for an account that predates that.
  const pendingCreation = useRef<Promise<boolean> | null>(null);

  const updateProfile = useLocalWrite(updateDietaryProfileWrite, {
    fallback: t('errors.codes.genericRetry'),
  });
  const addRestriction = useLocalWrite(addDietaryRestrictionWrite, {
    fallback: t('errors.codes.genericRetry'),
    // Both callers alert on the false return; a second alert stacks, and
    // a bulk add stacks one per restriction.
    present: 'none',
  });
  const removeRestriction = useLocalWrite(removeDietaryRestrictionWrite, {
    fallback: t('dietary.removeRestrictionFailed'),
    removal: true,
    present: 'none',
  });

  const dietaryProfile: DietaryProfileData | null = part
    ? {
        id: part.id,
        restrictions: restrictions.map(r => ({
          id: r.id,
          diet: r.diet,
          intolerance: r.intolerance,
          healthGoal: r.healthGoal,
          religiousDiet: r.religiousDiet,
          item: r.item,
          severity: r.severity,
          notes: r.notes,
        })),
        calorieTarget: part.calorieTarget,
        proteinTarget: part.proteinTarget,
        carbsTarget: part.carbsTarget,
        fatTarget: part.fatTarget,
        cooksFor: part.cooksFor,
        religiousDiet: part.religiousDiet ?? null,
        maxCookTimeMinutes: part.maxCookTimeMinutes,
      }
    : null;

  const updateDietaryProfile = async (updates: {
    calorieTarget?: number | null;
    proteinTarget?: number | null;
    carbsTarget?: number | null;
    fatTarget?: number | null;
    cooksFor?: number | null;
    maxCookTimeMinutes?: number | null;
    religiousDiet?: ReligiousDiet | null;
  }) => {
    // Null clears a field, as the API reads it; a field left out is kept.
    const settled = await updateProfile.send(
      { input: updates },
      { userId: user?.id, fields: updates },
    );
    return settled.status !== 'failed';
  };

  // Restrictions are added in parallel, and the server creates a missing
  // profile per add — concurrent creates collide on the unique `userId`.
  const ensureProfileExists = (): Promise<boolean> => {
    if (part) return Promise.resolve(true);
    const pending = pendingCreation.current;
    if (pending) return pending;
    const creation = updateDietaryProfile({}).then(created => {
      if (!created) pendingCreation.current = null;
      return created;
    });
    pendingCreation.current = creation;
    return creation;
  };

  const addDietaryRestriction = async (
    restriction: RestrictionKindInput,
    severity: RestrictionSeverity,
    notes?: string,
    id: string = generateEntityId(),
  ) => {
    if (!(await ensureProfileExists())) return false;
    const settled = await addRestriction.send(
      { input: { id, kind: restriction, severity, notes } },
      { row: restrictionRow(client.cache, id, restriction, severity, notes) },
    );
    return settled.status !== 'failed';
  };

  const removeDietaryRestriction = async (id: string) => {
    const settled = await removeRestriction.send({ input: { id } });
    return settled.status !== 'failed';
  };

  return {
    profile: dietaryProfile,
    // What an editor shows: the server's defaults until the first write
    // creates the profile. `null` only while the account is not held.
    editableProfile: dietaryProfile ?? (held ? DIETARY_PROFILE_DEFAULTS : null),
    loading,
    state,
    refetch: catchUp,
    updateDietaryProfile,
    addDietaryRestriction,
    removeDietaryRestriction,
  };
};
