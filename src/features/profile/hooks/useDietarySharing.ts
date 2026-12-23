import { useTranslation } from '#i18n';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useHomesRead } from '#features/home/hooks/useHomesRead';
import { updateDietarySharingWrite } from '#features/profile/offline/localWrites';

/** One of the caller's homes, and whether it sees their restrictions. */
export interface DietarySharingHome {
  id: string;
  name: string;
  shared: boolean;
}

/**
 * The caller's homes with their own dietary sharing switch in each, from the
 * homes' rows, and the write that flips one, which holds offline and queues; a
 * refusal says why and shows the server's state again.
 */
export function useDietarySharing() {
  const { t } = useTranslation('profile');
  const { homes: held } = useHomesRead();
  const updateSharing = useLocalWrite(updateDietarySharingWrite, {
    fallback: t('dietary.sharingFailed'),
    present: 'toast',
  });

  const memberships = (held ?? []).flatMap(home =>
    home.myMembership ? [{ home, membership: home.myMembership }] : [],
  );

  const setShared = async (homeId: string, shared: boolean) => {
    const entry = memberships.find(({ home }) => home.id === homeId);
    if (!entry) return;
    // Each toggle is a write of its own: one resent on reconnect writes nothing
    // twice, and a late "off" never undoes a later "on".
    await updateSharing.send(
      { input: { homeId, isSharingDietaryNeeds: shared } },
      {
        entity: { __typename: 'Membership', id: entry.membership.id },
        fields: { isSharingDietaryNeeds: shared },
      },
    );
  };

  const homes: DietarySharingHome[] = memberships.map(
    ({ home, membership }) => ({
      id: home.id,
      name: home.name,
      shared: membership.isSharingDietaryNeeds,
    }),
  );

  return { homes, setShared };
}
