import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { updateUserPreferencesWrite } from '#apollo/pendingWrites/sharedWrites';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { t } from '#i18n';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { signedInUserId } from '#store/accessors';
import { signalTutorialReset } from '#store/tipAccessors';
import { useUserId } from '#store/useAppStore';
import { heldAccountRow, useAccountRow } from './accountRow';
import type { AccountRow } from './accountRows.generated';
import {
  replayChange,
  type TutorialProgress,
  type TutorialProgressChange,
} from './domain/tutorialProgress';

const progressOf = (row: AccountRow | null): TutorialProgress => {
  const at = row?.settings?.lastUnpromptedTutorialAt;
  return {
    keys: new Set(row?.settings?.tutorialProgressKeys),
    lastUnpromptedAt: at ? Date.parse(at) : null,
  };
};

/** The signed-in person's tutorial progress, live; none until the row is held. */
export const useTutorialProgress = (): TutorialProgress =>
  progressOf(useAccountRow(useUserId() ?? null));

/** The signed-in person's tutorial progress as the device holds it now. */
export const heldTutorialProgress = (): TutorialProgress => {
  const userId = signedInUserId();
  return progressOf(userId ? heldAccountRow(userId) : null);
};

/**
 * Changes the signed-in person's tutorial progress: shown at once, sent
 * offline when back online. A refused change is undone without a word: a tip
 * shown again is no loss worth an alert.
 */
export async function changeTutorialProgress(
  client: ApolloClient,
  { add = [], remove = [], lastUnpromptedAt }: TutorialProgressChange,
): Promise<void> {
  const userId = signedInUserId() ?? undefined;
  const held = heldTutorialProgress().keys;
  const adding = add.filter(key => !held.has(key));
  const removing = remove.filter(key => held.has(key));
  if (
    !userId ||
    (adding.length === 0 &&
      removing.length === 0 &&
      lastUnpromptedAt === undefined)
  ) {
    return;
  }
  const at =
    lastUnpromptedAt === undefined
      ? {}
      : {
          lastUnpromptedTutorialAt:
            lastUnpromptedAt === null
              ? null
              : new Date(lastUnpromptedAt).toISOString(),
        };
  await sendLocalWrite(
    client.cache,
    updateUserPreferencesWrite,
    {
      input: {
        tutorialProgress: {
          ...(adding.length > 0 && { addTutorialProgressKeys: adding }),
          ...(removing.length > 0 && { removeTutorialProgressKeys: removing }),
          ...at,
        },
      },
    },
    write =>
      client.mutate({ mutation: UpdateUserPreferencesDocument, ...write }),
    { fallback: t('settings.updateFailed'), present: 'none' },
    { userId, fields: at, keys: { add: adding, remove: removing } },
  );
}

/** {@link changeTutorialProgress}, for a hook's callbacks. */
export function useChangeTutorialProgress(): (
  change: TutorialProgressChange,
) => void {
  const client = useApolloClient();
  return change => {
    void changeTutorialProgress(client, change);
  };
}

/**
 * Replay tips: every tour and tip the signed-in person has seen shows again,
 * on every device signed in.
 */
export async function replayTips(client: ApolloClient): Promise<void> {
  signalTutorialReset();
  await changeTutorialProgress(
    client,
    replayChange(heldTutorialProgress().keys),
  );
}

/** {@link replayTips}, for a screen's handler. */
export function useReplayTips(): () => void {
  const client = useApolloClient();
  return () => {
    void replayTips(client);
  };
}
