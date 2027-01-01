import { useRef } from 'react';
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
import type { DietaryRestriction } from '#entities/account/domain/dietaryRestriction';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import type {
  RestrictionChange,
  RestrictionOutcome,
} from '#features/profile/domain/restrictionChange';
import {
  dietaryProfileInputOf,
  updateDietaryProfileWrite,
} from '#features/profile/offline/localWrites';
import { useRestrictionWrites } from '#features/profile/offline/restrictionWrites';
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

/** What the server creates a profile with (`DietaryProfileRepository`). */
const DIETARY_PROFILE_DEFAULTS: Omit<DietaryProfile, 'id'> = {
  calorieTarget: null,
  proteinTarget: null,
  carbsTarget: null,
  fatTarget: null,
  cooksFor: null,
  religiousDiet: null,
  maxCookTimeMinutes: null,
};

/**
 * A write lands or is queued, else it failed. Only a failed change of the
 * profile's own fields is alerted here; a screen tells the rest in its words.
 */
export const useDietaryProfile = () => {
  const { t } = useTranslation('profile');
  const user = useUser();
  const { account } = useAccount();
  const part = account?.dietaryProfile ?? null;
  const { restrictions, held: restrictionsHeld } = useDietaryRestrictions();
  // Without the account's row, the server's defaults would read as its targets.
  const held = restrictionsHeld && account !== null;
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

  // Read as unknown, never as none: the account's row is there before its
  // restrictions are, after a sign-in or an update.
  const shownRestrictions: readonly ShownRestriction[] | null = held
    ? restrictions.map(({ item, ...restriction }) => ({
        ...restriction,
        item: item && { id: item.id, name: nameOf(item) },
      }))
    : null;

  const writes = useRestrictionWrites(shownRestrictions ?? []);

  /** `failed` is what a refusal says, where a screen has words for it. */
  const updateDietaryProfile = async (
    updates: DietaryProfileChanges,
    failed?: string,
  ) => {
    // Null clears a field, as the API reads it; a field left out is kept.
    const input = dietaryProfileInputOf(updates);
    const settled = await updateProfile.send(
      { input },
      { userId: user?.id, fields: input },
      failed === undefined ? undefined : { settle: { fallback: failed } },
    );
    return settled.status !== 'failed';
  };

  // Two saves may run at once, and the server creates a missing profile per
  // save: concurrent creates collide on the unique `userId`.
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

  /**
   * Saves the changes in one request, each settling by itself; what became of
   * each, in their order.
   */
  const saveRestrictions = async (
    changes: readonly RestrictionChange[],
  ): Promise<RestrictionOutcome[]> => {
    const others = changes.filter(({ type }) => type !== 'add');
    // Only a new restriction needs the profile there.
    const sent =
      others.length === changes.length || (await ensureProfileExists())
        ? changes
        : others;
    const outcomes = await writes.save(sent);
    return changes.map(change => outcomes[sent.indexOf(change)] ?? 'failed');
  };

  return {
    profile: part,
    /** The person's own, oldest first; null until the account is held. */
    restrictions: shownRestrictions,
    // What an editor shows: the server's defaults until the first write
    // creates the profile. `null` only while the account is not held.
    editableProfile: shownRestrictions && {
      ...(part ?? DIETARY_PROFILE_DEFAULTS),
      restrictions: shownRestrictions,
    },
    loading,
    state,
    refetch: readFeedAgain,
    updateDietaryProfile,
    saveRestrictions,
  };
};
