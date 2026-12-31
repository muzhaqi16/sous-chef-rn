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
import { isGoneCode } from '#apollo/utils/settleMutation';
import { isMilderSeverity, restrictionLabel } from '#domain/dietary';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation } from '#i18n';
import {
  addDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  dietaryProfileInputOf,
  updateDietaryProfileWrite,
  updateDietaryRestrictionWrite,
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

/** What became of a new severity: `gone` when the restriction was taken off elsewhere. */
export type SeverityChange = 'saved' | 'gone' | 'failed';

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
 * A write lands or is queued, else it failed: `true` or `false`, and a
 * `SeverityChange` for a new severity. Only a failed change of the profile's
 * own fields is alerted here; a screen tells the rest in its words.
 */
export const useDietaryProfile = () => {
  const { t } = useTranslation('profile');
  const user = useUser();
  const client = useApolloClient();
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
  const addRestriction = useLocalWrite(addDietaryRestrictionWrite, {
    fallback: t('errors.codes.genericRetry'),
    // Both callers alert on the false return; a second alert stacks, and
    // a bulk add stacks one per restriction.
    present: 'none',
  });
  const changeSeverity = useLocalWrite(updateDietaryRestrictionWrite, {
    fallback: t('dietaryProfile.changeReasonFailed'),
    present: 'none',
  });
  const removeRestriction = useLocalWrite(removeDietaryRestrictionWrite, {
    fallback: t('dietary.removeRestrictionFailed'),
    removal: true,
    present: 'none',
  });

  // Read as unknown, never as none: the account's row is there before its
  // restrictions are, after a sign-in or an update.
  const shownRestrictions: readonly ShownRestriction[] | null = held
    ? restrictions.map(({ item, ...restriction }) => ({
        ...restriction,
        item: item && { id: item.id, name: nameOf(item) },
      }))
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

  /** Changes how strictly a restriction holds; it stays on the list throughout. */
  const changeRestrictionSeverity = async (
    id: string,
    severity: RestrictionSeverity,
  ): Promise<SeverityChange> => {
    const restriction = shownRestrictions?.find(row => row.id === id);
    const settled = await changeSeverity.send(
      { input: { id, severity } },
      restriction && { fields: { itemName: restrictionLabel(restriction, t) } },
    );
    if (settled.status !== 'failed') return 'saved';
    if (!isGoneCode(settled.failure?.code ?? null)) return 'failed';
    void readFeedAgain();
    return 'gone';
  };

  const addDietaryRestriction = async (
    restriction: RestrictionKind,
    severity: RestrictionSeverity,
    { notes, id = generateEntityId() }: { notes?: string; id?: string } = {},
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
    if (settled.status === 'failed') return false;
    // What is restricted already, as by a product's food, answers as held: a
    // stricter severity is then a change of that one.
    const answer = settled.data?.addRestriction;
    const added =
      answer?.__typename === 'AddRestrictionPayload'
        ? answer.dietaryRestriction
        : null;
    if (!added || !isMilderSeverity(added.severity, severity)) return true;
    return (await changeRestrictionSeverity(added.id, severity)) === 'saved';
  };

  const removeDietaryRestriction = async (id: string) => {
    const settled = await removeRestriction.send({ input: { id } });
    return settled.status !== 'failed';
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
    addDietaryRestriction,
    changeRestrictionSeverity,
    removeDietaryRestriction,
  };
};
