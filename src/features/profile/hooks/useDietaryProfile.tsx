import { useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useUser, useIsApiUnavailable } from '#store/useAppStore';
import { useDataState } from '#hooks/app/useDataState';
import {
  useAccount,
  useDietaryRestrictions,
} from '#entities/account/accountData';
import type {
  DietaryProfile,
  DietaryProfileChanges,
} from '#entities/account/domain/account';
import type {
  DietaryRestriction,
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation } from '#i18n';
import {
  addDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  dietaryProfileInputOf,
  updateDietaryProfileWrite,
} from '#features/profile/offline/localWrites';
import {
  newRestrictionRow,
  restrictionKindInputOf,
} from '#features/profile/offline/restrictionRow';
import { useCatalogName } from '#hooks/data/useCatalogName';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';

/** A restriction as a screen lists it: a food by its name in the app's language. */
export type ShownRestriction = Omit<DietaryRestriction, 'item'> & {
  readonly item: { readonly id: string; readonly name: string } | null;
};

/** The person's dietary profile with their own restrictions, oldest first. */
type DietaryProfileWithRestrictions = DietaryProfile & {
  readonly restrictions: readonly ShownRestriction[];
};

/** What the server creates a profile with (`DietaryProfileRepository`). */
const DIETARY_PROFILE_DEFAULTS: Omit<DietaryProfileWithRestrictions, 'id'> = {
  restrictions: [],
  calorieTarget: null,
  proteinTarget: null,
  carbsTarget: null,
  fatTarget: null,
  cooksFor: null,
  religiousDiet: null,
  maxCookTimeMinutes: null,
};

/**
 * Every write resolves to `true` once it landed or is queued and `false` when
 * it failed. A failure is alerted here, except a removal: its screen names it.
 */
export const useDietaryProfile = () => {
  const { t } = useTranslation('profile');
  const user = useUser();
  const client = useApolloClient();
  const part = useAccount().account?.dietaryProfile ?? null;
  const { restrictions, held } = useDietaryRestrictions();
  const nameOf = useCatalogName();
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const loading = heldReadLoading({ held, offline, stalled });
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

  const dietaryProfile: DietaryProfileWithRestrictions | null = part
    ? {
        ...part,
        restrictions: restrictions.map(({ item, ...restriction }) => ({
          ...restriction,
          item: item && { id: item.id, name: nameOf(item) },
        })),
      }
    : null;

  const updateDietaryProfile = async (updates: DietaryProfileChanges) => {
    // Null clears a field, as the API reads it; a field left out is kept.
    const input = dietaryProfileInputOf(updates);
    const settled = await updateProfile.send(
      { input },
      { userId: user?.id, fields: input },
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
    restriction: RestrictionKind,
    severity: RestrictionSeverity,
    notes?: string,
    id: string = generateEntityId(),
  ) => {
    if (!(await ensureProfileExists())) return false;
    const settled = await addRestriction.send(
      {
        input: {
          id,
          restrictionKind: restrictionKindInputOf(restriction),
          severity,
          notes,
        },
      },
      {
        row: newRestrictionRow(client.cache, id, restriction, severity, notes),
      },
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
    refetch: readFeedAgain,
    updateDietaryProfile,
    addDietaryRestriction,
    removeDietaryRestriction,
  };
};
